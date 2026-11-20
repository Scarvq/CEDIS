import Link from "next/link";
import { Fragment } from "react";
import { Icon } from "../../components/icon";
import { messages } from "../../i18n";
import { formatLocalTime } from "../../i18n/format-time";
import {
  formatDistance,
  formatDuration,
  formatPreviewDate,
  formatPrice,
  formatTransfers,
} from "./format-preview";
import {
  previewJourneys,
  type PreviewJourney,
  type PreviewLeg,
  type PreviewStop,
} from "./preview-journeys";

const { showcase, transport } = messages;

function Time({ value }: { value: Date }) {
  return <time dateTime={value.toISOString()}>{formatLocalTime(value)}</time>;
}

function ModeBadge({ leg }: { leg: PreviewLeg }) {
  return (
    <span className="mode-badge" data-mode={leg.mode}>
      <Icon name={leg.mode} />
      <span className="sr-only">{transport[leg.mode]}</span>
      <span>{leg.line}</span>
    </span>
  );
}

function JourneyGraphic({ legs }: { legs: PreviewJourney["legs"] }) {
  return (
    <div className="journey-graphic" aria-hidden="true">
      <span className="route-node" />
      {legs.map((leg, index) => (
        <Fragment key={leg.line}>
          {index > 0 && <span className="route-node route-node--transfer" />}
          <div data-mode={leg.mode} className="route-segment">
            <Icon name={leg.mode} />
          </div>
        </Fragment>
      ))}
      <span className="route-node" />
    </div>
  );
}

function Status({ delay }: { delay: number }) {
  return (
    <span className="status-pill" data-delayed={delay > 0}>
      {delay > 0
        ? showcase.delay.replace("{count}", String(delay))
        : showcase.onTime}
    </span>
  );
}

function Platform({ platform }: { platform?: number }) {
  return platform === undefined ? null : (
    <span className="platform">
      {showcase.platform.replace("{number}", String(platform))}
    </span>
  );
}

export function JourneyShowcase() {
  return (
    <ul className="journey-results" role="list" aria-label={showcase.title}>
      {previewJourneys.map((journey) => {
        const first = journey.legs[0];
        const last = journey.legs[journey.legs.length - 1];
        const transfers = journey.legs.length - 1;
        const second = journey.legs[1];
        return (
          <li key={journey.id}>
            <Link
              className="journey-card surface"
              href={"/spojeni/" + journey.id}
            >
              <div className="journey-card__header">
                <strong className="journey-times">
                  <Time value={first.from.time} />
                  <span aria-hidden="true"> → </span>
                  <Time value={last.to.time} />
                </strong>
                <span>{formatDuration(first.from.time, last.to.time)}</span>
              </div>
              <JourneyGraphic legs={journey.legs} />
              <div className="journey-modes">
                {journey.legs.map((leg) => (
                  <ModeBadge key={leg.line} leg={leg} />
                ))}
              </div>
              <div className="journey-card__footer">
                <div>
                  <Status delay={first.delay} />
                  <span>{formatTransfers(transfers)}</span>
                  {transfers === 0 && (
                    <Platform platform={first.from.platform} />
                  )}
                  {transfers === 1 && second && (
                    <span>
                      · {formatDuration(first.to.time, second.from.time)}
                    </span>
                  )}
                </div>
                <strong title={showcase.price}>
                  {formatPrice(journey.fare)}
                </strong>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Occupancy({ level }: { level: PreviewLeg["occupancy"] }) {
  return (
    <span className="occupancy">
      <span>{showcase.occupancy}</span>
      <span className="sr-only">{showcase.occupancyLevels[level - 1]}</span>
      <span className="occupancy__meter" aria-hidden="true">
        {[1, 2, 3].map((step) => (
          <i key={step} data-filled={step <= level} />
        ))}
      </span>
    </span>
  );
}

function StopLine({ stop }: { stop: PreviewStop }) {
  return (
    <div className="stop-line">
      <strong>
        <Time value={stop.time} /> {stop.name}
      </strong>
      <Platform platform={stop.platform} />
    </div>
  );
}

export function JourneyDetail({ journey }: { journey: PreviewJourney }) {
  const first = journey.legs[0].from;
  const last = journey.legs[journey.legs.length - 1].to;
  const stats = [
    { label: showcase.duration, value: formatDuration(first.time, last.time) },
    { label: showcase.transfers, value: journey.legs.length - 1 },
    { label: showcase.distance, value: formatDistance(journey.distance) },
    { label: showcase.price, value: formatPrice(journey.fare) },
  ];

  return (
    <div className="detail-layout">
      <section
        className="journey-overview surface"
        aria-label={showcase.detail}
      >
        <p>
          {formatPreviewDate(first.time, true)} · {first.name} → {last.name}
        </p>
        <strong className="journey-times">
          <Time value={first.time} />
          <span aria-hidden="true"> → </span>
          <Time value={last.time} />
        </strong>
        <JourneyGraphic legs={journey.legs} />
        <dl className="overview-stats">
          {stats.map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div>
        <section
          aria-labelledby="timeline-title"
          className="timeline-panel surface"
        >
          <h2 id="timeline-title" className="sr-only">
            {showcase.timeline}
          </h2>
          <ol className="timeline" role="list">
            {journey.legs.map((leg, index) => {
              const previous = journey.legs[index - 1];
              const from = leg.from;
              return (
                <Fragment key={leg.line}>
                  {previous && (
                    <li className="transfer-panel">
                      <strong>
                        {showcase.transferAt.replace(
                          "{duration}",
                          formatDuration(previous.to.time, from.time),
                        )}
                      </strong>
                      <p>
                        {from.name}
                        {previous.to.platform !== undefined &&
                          from.platform !== undefined && (
                            <>
                              {" "}
                              · <Platform
                                platform={previous.to.platform}
                              /> → <Platform platform={from.platform} />
                            </>
                          )}
                      </p>
                    </li>
                  )}
                  <li className="timeline-leg" data-mode={leg.mode}>
                    <div className="timeline-leg__header">
                      <ModeBadge leg={leg} />
                      <span>{showcase.operators[leg.operator]}</span>
                    </div>
                    <StopLine stop={leg.from} />
                    <div className="timeline-leg__metadata">
                      <Status delay={leg.delay} />
                      <span>{formatDuration(leg.from.time, leg.to.time)}</span>
                      <Occupancy level={leg.occupancy} />
                    </div>
                    {leg.via.length > 0 && (
                      <ol className="timeline-stops" role="list">
                        {leg.via.map((stop) => (
                          <li key={stop.time.toISOString()}>
                            <Time value={stop.time} />
                            <span>{stop.name}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                    <StopLine stop={leg.to} />
                    <ul className="amenities" role="list">
                      {leg.amenities.map((item) => (
                        <li key={item}>{showcase.amenities[item]}</li>
                      ))}
                    </ul>
                  </li>
                </Fragment>
              );
            })}
          </ol>
        </section>
        <div className="detail-actions">
          <button
            className="primary-button primary-button--disabled"
            type="button"
            disabled
          >
            {showcase.save}
          </button>
          <button type="button" disabled>
            {showcase.share}
          </button>
          <button type="button" disabled>
            {showcase.notify}
          </button>
        </div>
        <p className="detail-note">{showcase.detailNote}</p>
      </div>
    </div>
  );
}
