import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { messages } from "../i18n";
import { formatServiceDate, formatJourneyMinute } from "../journeys/time";
import type {
  PlannerConnection,
  PlannerLeg,
  PlannerTransfer,
} from "../journeys/passenger-contract";
import { modeLabels, type PlannerMode } from "../journeys/networks";
import type { StopId } from "../transport/model";
import { Icon } from "./icon";

const copy = messages.operational;
const modeIcons = {
  rail: "train",
  bus: "bus",
  tram: "tram",
  metro: "metro",
  trolleybus: "trolley",
  ferry: "ferry",
  funicular: "funicular",
} as const;

export function ModeIcon({ mode }: { mode: PlannerMode }) {
  return <Icon name={modeIcons[mode]} />;
}

export function modeColor(mode: PlannerMode) {
  return mode === "rail" ? "train" : mode;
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

function LineBadge({ leg }: { leg: PlannerLeg }) {
  return (
    <span className="live-line" data-mode={modeColor(leg.mode)}>
      <ModeIcon mode={leg.mode} />
      <span className="sr-only">
        {modeLabels[leg.mode]} · {copy.line}{" "}
      </span>
      {leg.lineCode}
    </span>
  );
}

function JourneyGraphic({ legs }: { legs: readonly PlannerLeg[] }) {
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
  href,
  id,
  onOpen,
}: {
  connection: PlannerConnection;
  name: StopName;
  id: string;
  href: string;
  onOpen?: () => void;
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
  const firstLeg = connection.fictional ? undefined : connection.legs[0];
  const boardingInfo = [
    firstLeg?.headsign && "Směr " + firstLeg.headsign,
    firstLeg?.boarding.platform && "nástupiště " + firstLeg.boarding.platform,
  ]
    .filter(Boolean)
    .join(" · ");
  const walkingMinutes = connection.fictional
    ? 0
    : connection.transfers.reduce(
        (total, change) => total + (change.walkingMinutes ?? 0),
        0,
      );
  return (
    <Link
      href={href}
      onNavigate={onOpen}
      prefetch={false}
      className="journey-card surface live-card"
      id={id}
    >
      <span className="journey-card__header">
        <strong className="journey-times">
          {formatJourneyMinute(departure)} <span aria-hidden="true">→</span>{" "}
          {formatJourneyMinute(arrival)}
        </strong>
        <span>{duration(durationMinutes)}</span>
      </span>
      <span className="live-card__endpoints">
        <span>{name(fromStopId)}</span>
        <span aria-hidden="true">→</span>
        <span>{name(toStopId)}</span>
      </span>
      <JourneyGraphic legs={legs} />
      <span className="journey-modes">
        {legs.map((leg) => (
          <LineBadge key={leg.tripId} leg={leg} />
        ))}
        {boardingInfo && (
          <span className="pid-journey-meta">{boardingInfo}</span>
        )}
      </span>
      <span className="journey-card__footer">
        <span>
          {transfers(transferCount)}
          {walkingMinutes > 0 && " · pěšky " + duration(walkingMinutes)}
        </span>
        <Icon name="right" />
      </span>
      <span className="sr-only">{copy.showDetail}</span>
    </Link>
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
      <span className="live-call__stop">{stop}</span>
      <span className="live-call__times">
        {arrival != null && (
          <span>
            {copy.to} <strong>{formatJourneyMinute(arrival)}</strong>
          </span>
        )}
        {departure != null && (
          <span>
            {copy.from} <strong>{formatJourneyMinute(departure)}</strong>
          </span>
        )}
      </span>
      {intermediate &&
        arrival != null &&
        departure != null &&
        departure > arrival && (
          <span className="live-call__dwell">
            Pobyt {duration(departure - arrival)}
          </span>
        )}
    </li>
  );
}

function LegEndpoint({
  stop,
  minute,
  boarding = false,
  children,
}: {
  stop: string;
  minute: number;
  boarding?: boolean;
  children?: ReactNode;
}) {
  const time = formatJourneyMinute(minute);
  return (
    <div
      className="journey-story__endpoint"
      data-event={boarding ? "departure" : "arrival"}
    >
      <div className="journey-story__time">
        <time dateTime={time.slice(0, 5)}>{time}</time>
        <span>{boarding ? copy.from : copy.to}</span>
      </div>
      <div className="journey-story__stop">
        <p>{stop}</p>
        {children}
      </div>
    </div>
  );
}

function platformInfo(
  endpoint: PlannerLeg["boarding"] | PlannerLeg["alighting"],
) {
  const platform = "platform" in endpoint ? endpoint.platform : undefined;
  const onRequest = "requestStop" in endpoint && endpoint.requestStop;
  return [platform && "Nástupiště " + platform, onRequest && "Na znamení"]
    .filter(Boolean)
    .join(" · ");
}

function PlannerLegStory({
  leg,
  name,
  calls,
}: {
  leg: PlannerLeg;
  name: StopName;
  calls: readonly ReactNode[];
}) {
  return (
    <li className="journey-story__leg" data-mode={modeColor(leg.mode)}>
      <LegEndpoint
        stop={name(leg.boarding.stopId)}
        minute={leg.boarding.departure}
        boarding
      >
        <div className="live-leg__label">
          <LineBadge leg={leg} />
          <span>
            {"headsign" in leg && leg.headsign
              ? "Směr " + leg.headsign
              : modeLabels[leg.mode]}
          </span>
        </div>
        {platformInfo(leg.boarding) && (
          <p className="pid-platform">{platformInfo(leg.boarding)}</p>
        )}
      </LegEndpoint>
      {calls.length > 0 && (
        <div className="journey-story__intermediate">
          <ol aria-label="Mezizastávky">{calls}</ol>
        </div>
      )}
      <LegEndpoint
        stop={name(leg.alighting.stopId)}
        minute={leg.alighting.arrival}
      >
        {platformInfo(leg.alighting) && (
          <p className="pid-platform">{platformInfo(leg.alighting)}</p>
        )}
      </LegEndpoint>
    </li>
  );
}

function Transfer({
  change,
  name,
  story,
}: {
  change: PlannerTransfer;
  name: StopName;
  story: boolean;
}) {
  const walk = "walkingMinutes" in change ? change.walkingMinutes : undefined;
  const arrivalStop = name(change.stopId);
  const boardingStop =
    "boardingStopId" in change ? name(change.boardingStopId) : arrivalStop;
  const stops =
    arrivalStop === boardingStop
      ? arrivalStop
      : arrivalStop + " → " + boardingStop;
  if (story) {
    const next = formatJourneyMinute(change.departure);
    return (
      <li className="journey-story__transfer">
        <h3>
          <span>Přestup</span> {stops}
        </h3>
        <div className="journey-story__transfer-times">
          {walk ? (
            <p>
              <strong>Pěší přesun · {duration(walk)}</strong>
            </p>
          ) : (
            <p>
              <strong>{duration(change.waitMinutes)}</strong> čekání
            </p>
          )}
          <p>
            Další odjezd <time dateTime={next.slice(0, 5)}>{next}</time>
          </p>
        </div>
        {change.minimumMinutes > 0 && change.minimumMinutes !== walk && (
          <p className="journey-story__minimum">
            {copy.minimum} {duration(change.minimumMinutes)}
          </p>
        )}
      </li>
    );
  }
  return (
    <li className="live-transfer">
      <Icon name="clock" />
      <div>
        <strong>Přestup · {stops}</strong>
        <p className="transfer-times">
          {copy.to} <b>{formatJourneyMinute(change.arrival)}</b>
          {" · "}
          {copy.from} <b>{formatJourneyMinute(change.departure)}</b>
        </p>
        <p>
          {walk ? "Pěší přesun" : copy.wait}{" "}
          <b>{duration(walk ?? change.waitMinutes)}</b>
        </p>
        <p>
          {copy.minimum} <b>{duration(change.minimumMinutes)}</b>
        </p>
      </div>
    </li>
  );
}

export function JourneySummary({
  connection,
}: {
  connection: PlannerConnection;
}) {
  return (
    <div className="journey-summary">
      <p className="journey-summary__date">
        {formatServiceDate(connection.serviceDate)}
      </p>
      <p className="journey-times">
        <time
          aria-label={
            copy.from + " " + formatJourneyMinute(connection.departure)
          }
        >
          {formatJourneyMinute(connection.departure)}
        </time>
        <span aria-hidden="true"> → </span>
        <time
          aria-label={copy.to + " " + formatJourneyMinute(connection.arrival)}
        >
          {formatJourneyMinute(connection.arrival)}
        </time>
      </p>
      <p>
        {duration(connection.durationMinutes)} ·{" "}
        {transfers(connection.transferCount)}
      </p>
      <ul className="journey-summary__lines" aria-label="Linky" role="list">
        {connection.legs.map((leg) => (
          <li key={leg.tripId}>
            <LineBadge leg={leg} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OperationalTimeline({
  connection,
  name,
  story = false,
}: {
  connection: PlannerConnection;
  name: StopName;
  story?: boolean;
}) {
  return (
    <ol
      className={story ? "journey-story" : "live-itinerary"}
      aria-label={messages.showcase.timeline}
      role="list"
    >
      {connection.legs.flatMap((leg, index) => {
        const calls = leg.intermediateStops.map((call) => (
          <Call
            key={call.id}
            stop={name(call.stopId)}
            arrival={call.arrival}
            departure={call.departure}
            intermediate
          />
        ));
        const step = story ? (
          <PlannerLegStory
            key={leg.tripId}
            leg={leg}
            name={name}
            calls={calls}
          />
        ) : (
          <li
            key={leg.tripId}
            className="live-leg"
            data-mode={modeColor(leg.mode)}
          >
            <div className="live-leg__label">
              <LineBadge leg={leg} />
              <span>{modeLabels[leg.mode]}</span>
            </div>
            <ol className="live-leg__calls">
              <Call
                stop={name(leg.boarding.stopId)}
                departure={leg.boarding.departure}
              />
              {calls}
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
                story={story}
              />,
            ]
          : [step];
      })}
    </ol>
  );
}
