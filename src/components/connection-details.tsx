import Link from "next/link";
import { messages } from "../i18n";
import {
  detailPath,
  journeyHref,
  journeyMapPath,
} from "../journeys/route-state";
import type { PlannerStop } from "../journeys/contract";
import type {
  PlannerConnection,
  PlannerQuery,
} from "../journeys/passenger-contract";
import type { PassengerMapNetwork } from "../maps/contract";
import type { StopId } from "../transport/model";
import { Icon } from "./icon";
import { ResultsBackLink } from "./results-back-link";
import { JourneyMapContent } from "./journey-map-content";
import { JourneySummary, OperationalTimeline } from "./operational-journey";

interface ConnectionDetailsProps {
  readonly connection: PlannerConnection;
  readonly network?: PassengerMapNetwork;
  readonly stops: readonly PlannerStop[];
  readonly query: PlannerQuery;
  readonly map?: boolean;
}

export function ConnectionDetails({
  connection,
  stops,
  query,
  map = false,
  network,
}: ConnectionDetailsProps) {
  const names = new Map(stops.map(({ id, name }) => [id, name]));
  const name = (id: StopId) => names.get(id) ?? id;
  const endpoints =
    name(connection.fromStopId) + " → " + name(connection.toStopId);
  const title = map ? messages.maps.journey : messages.operational.detail;
  return (
    <article
      className={
        map ? "connection-page connection-page--map" : "connection-page"
      }
    >
      <header className="connection-page__header">
        {map ? (
          <Link
            className="live-link connection-page__back"
            href={journeyHref(detailPath, query, connection.id)}
            prefetch={false}
          >
            <Icon name="left" />
            {messages.maps.backDetail}
          </Link>
        ) : (
          <ResultsBackLink href={journeyHref("/", query)}>
            <Icon name="left" />
            {messages.operational.backResults}
          </ResultsBackLink>
        )}
        <div className="journey-heading">
          <h1 id="hlavni-obsah" tabIndex={-1}>
            {title}
          </h1>
          {!connection.fictional && (
            <span className="network-beta">PID BETA</span>
          )}
        </div>
        <p className="connection-page__endpoints">{endpoints}</p>
      </header>
      {map ? (
        <div className="live-detail--map">
          <JourneyMapContent
            connection={connection}
            stops={stops}
            network={network}
          />
        </div>
      ) : (
        <div className="connection-page__layout">
          <section
            aria-label="Přehled spojení"
            className="connection-page__summary"
          >
            <div className="connection-page__summary-content">
              <JourneySummary connection={connection} />
              <p className="connection-page__delay">
                {connection.fictional
                  ? "Zpoždění není k dispozici"
                  : "Plánovaný jízdní řád PID"}
              </p>
            </div>
            <Link
              className="map-action"
              href={journeyHref(journeyMapPath, query, connection.id)}
              prefetch={false}
            >
              <Icon name="map" />
              {messages.maps.open}
            </Link>
          </section>
          <section
            aria-labelledby="connection-itinerary-heading"
            className="connection-page__itinerary"
          >
            <h2 id="connection-itinerary-heading">Průběh spojení</h2>
            <OperationalTimeline connection={connection} name={name} story />
          </section>
          <section
            className="connection-page__map"
            aria-labelledby="connection-map-heading"
          >
            <h2 id="connection-map-heading">Mapa spojení</h2>
            <div
              className="connection-page__map-preview"
              aria-label="Náhled mapy spojení"
              role="region"
            >
              <JourneyMapContent
                connection={connection}
                stops={stops}
                network={network}
                preview
              />
            </div>
          </section>
        </div>
      )}
    </article>
  );
}
