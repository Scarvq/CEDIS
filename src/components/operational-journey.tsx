import Link from "next/link";
import { Fragment, type ReactNode } from "react";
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
  href,
  id,
  onOpen,
}: {
  connection: JourneyConnection;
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
          {formatServiceMinute(departure)} <span aria-hidden="true">→</span>{" "}
          {formatServiceMinute(arrival)}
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
      </span>
      <span className="journey-card__footer">
        <span>{transfers(transferCount)}</span>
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
            {copy.to} <strong>{formatServiceMinute(arrival)}</strong>
          </span>
        )}
        {departure != null && (
          <span>
            {copy.from} <strong>{formatServiceMinute(departure)}</strong>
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
  const time = formatServiceMinute(minute);
  return (
    <div
      className="journey-story__endpoint"
      data-event={boarding ? "departure" : "arrival"}
    >
      <div className="journey-story__time">
        <time dateTime={time}>{time}</time>
        <span>{boarding ? copy.from : copy.to}</span>
      </div>
      <div className="journey-story__stop">
        <p>{stop}</p>
        {children}
      </div>
    </div>
  );
}

function JourneyLegStory({
  leg,
  name,
  calls,
}: {
  leg: JourneyLeg;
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
          <span aria-hidden="true">{copy[leg.mode]}</span>
        </div>
      </LegEndpoint>
      {calls.length > 0 && (
        <div className="journey-story__intermediate">
          <ol aria-label="Mezizastávky">{calls}</ol>
        </div>
      )}
      <LegEndpoint
        stop={name(leg.alighting.stopId)}
        minute={leg.alighting.arrival}
      />
    </li>
  );
}

function Transfer({
  change,
  name,
  story,
}: {
  change: JourneyTransfer;
  name: StopName;
  story: boolean;
}) {
  if (story) {
    const next = formatServiceMinute(change.departure);
    return (
      <li className="journey-story__transfer">
        <h3>
          <span>Přestup</span> {name(change.stopId)}
        </h3>
        <div className="journey-story__transfer-times">
          <p>
            <strong>{duration(change.waitMinutes)}</strong> čekání
          </p>
          <p>
            Další odjezd <time dateTime={next}>{next}</time>
          </p>
        </div>
        {change.minimumMinutes > 0 && (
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
        <strong>Přestup · {name(change.stopId)}</strong>
        <p className="transfer-times">
          {copy.to} <b>{formatServiceMinute(change.arrival)}</b>
          {" · "}
          {copy.from} <b>{formatServiceMinute(change.departure)}</b>
        </p>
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

export function JourneySummary({
  connection,
}: {
  connection: JourneyConnection;
}) {
  return (
    <div className="journey-summary">
      <p className="journey-summary__date">
        {formatServiceDate(connection.serviceDate)}
      </p>
      <p className="journey-times">
        <time
          aria-label={
            copy.from + " " + formatServiceMinute(connection.departure)
          }
        >
          {formatServiceMinute(connection.departure)}
        </time>
        <span aria-hidden="true"> → </span>
        <time
          aria-label={copy.to + " " + formatServiceMinute(connection.arrival)}
        >
          {formatServiceMinute(connection.arrival)}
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
  connection: JourneyConnection;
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
          <JourneyLegStory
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
              <span>{copy[leg.mode]}</span>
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
