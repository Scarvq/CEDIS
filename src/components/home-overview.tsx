import type { ReactNode } from "react";
import Link from "next/link";
import { messages } from "../i18n";
import {
  type JourneySearchRequest,
  type StopCatalog,
  plannerModes,
} from "../journeys/contract";
import type { RecentSearch } from "../journeys/recent";
import { Icon } from "./icon";
import { ModeIcon, modeColor } from "./operational-journey";

const lastUsed = new Intl.DateTimeFormat("cs-CZ", {
  timeZone: "Europe/Prague",
  day: "numeric",
  month: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

interface HomeOverviewProps {
  readonly mapPreview?: ReactNode;
  readonly catalog?: StopCatalog;
  readonly recent: readonly RecentSearch[];
  readonly onReuse: (query: JourneySearchRequest) => void;
}

export function HomeOverview({
  catalog,
  recent,
  onReuse,
  mapPreview,
}: HomeOverviewProps) {
  const names = new Map(catalog?.stops.map(({ id, name }) => [id, name]));
  const usable = catalog
    ? recent.filter(
        ({ query }) =>
          names.has(query.fromStopId) &&
          names.has(query.toStopId) &&
          query.serviceDate >= catalog.calendar.startDate &&
          query.serviceDate <= catalog.calendar.endDate,
      )
    : [];

  return (
    <aside className="home-overview" aria-label="Přehled plánovače">
      <section
        className="home-recent-section"
        aria-labelledby="home-recent-heading"
      >
        <h2 id="home-recent-heading">Nedávná hledání</h2>
        {usable.length > 0 ? (
          <ul className="home-recent">
            {usable.map(({ query, usedAt }) => (
              <li key={query.fromStopId + "/" + query.toStopId}>
                <button type="button" onClick={() => onReuse(query)}>
                  <span className="home-recent__copy">
                    <strong>
                      {names.get(query.fromStopId)}{" "}
                      <span className="home-recent__direction">→</span>{" "}
                      {names.get(query.toStopId)}
                    </strong>
                    <span>
                      Hledáno {lastUsed.format(usedAt)} ·{" "}
                      {query.allowedModes
                        ?.map((mode) => messages.operational[mode])
                        .join(", ")}
                    </span>
                  </span>
                  <Icon name="right" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="home-recent-empty">
            Zatím nemáte žádná nedávná hledání.
          </p>
        )}
      </section>
      <section className="home-region" aria-labelledby="home-region-heading">
        <h2 id="home-region-heading">Demonstrační region CEDIS</h2>
        {mapPreview}
        <div className="home-region__footer">
          <div>
            <p className="home-region__description">
              Fiktivní síť a ukázkové jízdní řády.
            </p>
            <div className="home-region__facts">
              {catalog && (
                <p className="home-region__count">
                  <strong>{catalog.stops.length}</strong> zastávek
                </p>
              )}
              <ul className="home-region__modes" aria-label="Druhy dopravy">
                {plannerModes.map((mode) => (
                  <li key={mode} data-mode={modeColor(mode)}>
                    <ModeIcon mode={mode} />
                    {messages.operational[mode]}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <Link className="map-action" href="/mapa" prefetch={false}>
            <Icon name="map" />
            Otevřít mapu regionu
          </Link>
        </div>
      </section>
    </aside>
  );
}
