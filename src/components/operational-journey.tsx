import { messages } from "../i18n";
import { formatServiceDate, formatServiceMinute } from "../journeys/time";
import type {
  JourneyConnection,
  JourneyLeg,
  JourneyTransfer,
} from "../search/types";
import type { StopId, TransportMode } from "../transport/model";
import { Icon } from "./icon";

const copy = messages.operational;
const modeIcons = { rail: "train", bus: "bus", tram: "tram" } as const;

export function ModeIcon({ mode }: { mode: TransportMode }) {
  return <Icon name={modeIcons[mode]} />;
}

export function modeColor(mode: TransportMode) {
  return modeIcons[mode];
}

type StopName = (stop: StopId) => string;

function duration(minutes: number) {
  return minutes + " " + copy.minutes;
}

function transfers(count: number) {
  if (count === 0) return copy.direct;
  const label =
    count === 1
      ? copy.transfersOne
      : count <= 4
        ? copy.transfersFew
        : copy.transfersMany;
  return count + " " + label;
}

function LineBadge({ leg }: { leg: JourneyLeg }) {
  return (
    <span className="live-line" data-mode={modeColor(leg.mode)}>
      <ModeIcon mode={leg.mode} />
      <span className="sr-only">
        {copy[leg.mode]} · {copy.line}{" "}
      </span>
      {leg.lineCode}
    </span>
  );
}

export function ConnectionCard({
  connection,
  name,
  selected,
  onSelect,
  id,
}: {
  connection: JourneyConnection;
  name: StopName;
  id: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const {
    departure,
    arrival,
    durationMinutes,
    transferCount,
    fromStopId,
    toStopId,
    legs,
  } = connection;
  const span = Math.max(durationMinutes, 1);
  return (
    <button
      type="button"
      className="journey-card surface live-card"
      id={id}
      aria-expanded={selected}
      onClick={onSelect}
    >
      <span className="live-card__top">
        <strong>
          {formatServiceMinute(departure)} <span aria-hidden="true">→</span>
          <span className="sr-only"> {copy.to} </span>{" "}
          {formatServiceMinute(arrival)}
        </strong>
        <span>{duration(durationMinutes)}</span>
      </span>
      <span className="live-card__stops">
        {name(fromStopId)} <span aria-hidden="true">→</span> {name(toStopId)}
      </span>
      <span className="live-route" aria-hidden="true">
        {legs.map((leg, index) => (
          <span
            key={leg.tripId}
            data-mode={modeColor(leg.mode)}
            style={{
              flexGrow: Math.max(
                leg.alighting.arrival - leg.boarding.departure,
                1,
              ),
              marginInlineEnd:
                index < connection.transfers.length
                  ? (connection.transfers[index].waitMinutes / span) * 16 + "%"
                  : undefined,
            }}
          />
        ))}
      </span>
      <span className="live-card__foot">
        <span className="live-card__lines">
          {legs.map((leg) => (
            <LineBadge key={leg.tripId} leg={leg} />
          ))}
        </span>
        <span>{transfers(transferCount)}</span>
        <Icon name="right" />
      </span>
      <span className="sr-only">{copy.showDetail}</span>
    </button>
  );
}

function Call({
  stop,
  arrival,
  departure,
  intermediate = false,
}: {
  stop: string;
  arrival?: number | null;
  departure?: number | null;
  intermediate?: boolean;
}) {
  return (
    <li
      className={
        intermediate ? "live-call live-call--intermediate" : "live-call"
      }
    >
      <span>{stop}</span>
      <span className="live-call__times">
        {arrival != null && (
          <span>
            {copy.to} <strong>{formatServiceMinute(arrival)}</strong>
          </span>
        )}
        {departure != null && (
          <span>
            {copy.from} <strong>{formatServiceMinute(departure)}</strong>
          </span>
        )}
      </span>
    </li>
  );
}

function Transfer({
  change,
  name,
}: {
  change: JourneyTransfer;
  name: StopName;
}) {
  return (
    <li className="live-transfer">
      <Icon name="clock" />
      <div>
        <strong>{name(change.stopId)}</strong>
        <p>
          {copy.wait} <b>{duration(change.waitMinutes)}</b>
        </p>
        <p>
          {copy.minimum} <b>{duration(change.minimumMinutes)}</b>
        </p>
      </div>
    </li>
  );
}

export function OperationalTimeline({
  connection,
  name,
}: {
  connection: JourneyConnection;
  name: StopName;
}) {
  return (
    <>
      <div className="live-detail__intro">
        <strong>
          {name(connection.fromStopId)} <span aria-hidden="true">→</span>{" "}
          {name(connection.toStopId)}
        </strong>
        <p>{formatServiceDate(connection.serviceDate)}</p>
        <p>
          {copy.duration} <b>{duration(connection.durationMinutes)}</b> ·{" "}
          {transfers(connection.transferCount)}
        </p>
      </div>
      <ol className="live-itinerary" aria-label={messages.showcase.timeline}>
        {connection.legs.flatMap((leg, index) => {
          const step = (
            <li
              key={leg.tripId}
              className="live-leg"
              data-mode={modeColor(leg.mode)}
            >
              <div className="live-leg__label">
                <LineBadge leg={leg} />
                <span>{copy[leg.mode]}</span>
              </div>
              <ol className="live-leg__calls">
                <Call
                  stop={name(leg.boarding.stopId)}
                  departure={leg.boarding.departure}
                />
                {leg.intermediateStops.map((call) => (
                  <Call
                    key={call.id}
                    stop={name(call.stopId)}
                    arrival={call.arrival}
                    departure={call.departure}
                    intermediate
                  />
                ))}
                <Call
                  stop={name(leg.alighting.stopId)}
                  arrival={leg.alighting.arrival}
                />
              </ol>
            </li>
          );
          const change = connection.transfers[index];
          return change
            ? [
                step,
                <Transfer
                  key={change.toTripId + "-transfer"}
                  change={change}
                  name={name}
                />,
              ]
            : [step];
        })}
      </ol>
    </>
  );
}
