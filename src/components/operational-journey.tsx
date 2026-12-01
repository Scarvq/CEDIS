import { Fragment } from "react";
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

function JourneyGraphic({ legs }: { legs: readonly JourneyLeg[] }) {
  return (
    <span className="journey-graphic" aria-hidden="true">
      <span className="route-node" />
      {legs.map((leg, index) => (
        <Fragment key={leg.tripId}>
          {index > 0 && <span className="route-node route-node--transfer" />}
          <span className="route-segment" data-mode={modeColor(leg.mode)}>
            <ModeIcon mode={leg.mode} />
          </span>
        </Fragment>
      ))}
      <span className="route-node" />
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
  return (
    <button
      type="button"
      className="journey-card surface live-card"
      id={id}
      aria-expanded={selected}
      onClick={onSelect}
    >
      <span className="journey-card__header">
        <strong className="journey-times">
          {formatServiceMinute(departure)} <span aria-hidden="true">→</span>{" "}
          {formatServiceMinute(arrival)}
        </strong>
        <span>{duration(durationMinutes)}</span>
      </span>
      <span className="live-card__endpoints">
        {name(fromStopId)} <span aria-hidden="true">→</span> {name(toStopId)}
      </span>
      <JourneyGraphic legs={legs} />
      <span className="journey-modes">
        {legs.map((leg) => (
          <LineBadge key={leg.tripId} leg={leg} />
        ))}
      </span>
      <span className="journey-card__footer">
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
      <div className="live-detail__intro operational-overview">
        <p>
          {formatServiceDate(connection.serviceDate)} ·{" "}
          {name(connection.fromStopId)} → {name(connection.toStopId)}
        </p>
        <strong className="journey-times">
          {formatServiceMinute(connection.departure)}{" "}
          <span aria-hidden="true">→</span>{" "}
          {formatServiceMinute(connection.arrival)}
        </strong>
        <JourneyGraphic legs={connection.legs} />
        <dl className="overview-stats">
          <div>
            <dt>{copy.duration}</dt>
            <dd>{duration(connection.durationMinutes)}</dd>
          </div>
          <div>
            <dt>{messages.showcase.transfers}</dt>
            <dd>{transfers(connection.transferCount)}</dd>
          </div>
        </dl>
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
