import type { ScheduledTrip } from "../journeys/scheduled-trip";
import { formatJourneyMinute, formatServiceDate } from "../journeys/time";
import { modeLabels } from "../journeys/networks";
import { ModeIcon, modeColor } from "./operational-journey";
import { TripMap } from "./trip-map";
import { BoardBack } from "./departure-navigation";

export function TripDetail({
  trip,
  back,
  date,
}: {
  trip?: ScheduledTrip;
  back: string;
  date?: string;
}) {
  return (
    <article className="connection-page trip-detail">
      <header className="connection-page__header">
        <BoardBack href={back} />
        <h1 id="hlavni-obsah" tabIndex={-1}>
          Detail spoje
        </h1>
        {trip && (
          <p className="connection-page__endpoints">
            <span className="departure-line" data-mode={modeColor(trip.mode)}>
              <ModeIcon mode={trip.mode} />
              {trip.line}
            </span>{" "}
            → {trip.destination}
          </p>
        )}
      </header>
      {trip && date ? (
        <div className="connection-page__layout">
          <section
            className="connection-page__itinerary"
            aria-label="Zastávky spoje"
          >
            <p className="trip-schedule">
              {trip.regional ? "Regionální autobus" : modeLabels[trip.mode]} ·{" "}
              {formatServiceDate(date)} · Plánovaný jízdní řád
            </p>
            <ol
              className="journey-story journey-story__leg"
              data-mode={modeColor(trip.mode)}
            >
              {trip.calls.map((call, index) => {
                const first = index === 0,
                  last = index === trip.calls.length - 1;
                const time = first
                  ? call.departure
                  : (call.arrival ?? call.departure);
                const note = [
                  first ? "Nástupní zastávka" : last ? "Konečná" : null,
                  call.platform && "Nástupiště " + call.platform,
                  call.requestStop && "Na znamení",
                  !first && !last && call.boardingOnly && "Pouze nástup",
                  !first && !last && call.alightingOnly && "Pouze výstup",
                  call.phoneBooking && "Nutná telefonická domluva",
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li
                    key={index}
                    className="journey-story__endpoint"
                    data-event={
                      first ? "departure" : last ? "arrival" : "intermediate"
                    }
                  >
                    <div className="journey-story__time">
                      {time !== null && (
                        <time>{formatJourneyMinute(time)}</time>
                      )}
                      {time !== null && (
                        <span className={first || last ? undefined : "sr-only"}>
                          {first || call.arrival === null
                            ? "Odjezd"
                            : "Příjezd"}
                        </span>
                      )}
                    </div>
                    <div className="journey-story__stop">
                      <p>{call.name}</p>
                      {note && <div className="trip-note">{note}</div>}
                      {!last &&
                        call.departure !== null &&
                        call.arrival !== null &&
                        call.departure !== call.arrival && (
                          <div className="trip-note">
                            {first ? "Příjezd" : "Odjezd"}{" "}
                            <time>
                              {formatJourneyMinute(
                                first ? call.arrival : call.departure,
                              )}
                            </time>
                          </div>
                        )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
          {trip.map && (
            <section className="connection-page__map" aria-label="Mapa spoje">
              <h2>Mapa spoje</h2>
              <div className="connection-page__map-preview">
                <TripMap map={trip.map} />
              </div>
            </section>
          )}
        </div>
      ) : (
        <p role="status">
          Detail tohoto spoje není k dispozici. Vyberte prosím odjezd z
          aktuálního jízdního řádu.
        </p>
      )}
    </article>
  );
}
