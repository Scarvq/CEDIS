import type { Metadata } from "next";
import { ProviderRegistry } from "../../providers/registry";
import {
  formatServiceDate,
  formatServiceMinute,
  parseDepartureTime,
  pragueDeparture,
} from "../../journeys/time";
import { ModeIcon, modeColor } from "../../components/operational-journey";

export const metadata: Metadata = { title: "Odjezdy" };
export const dynamic = "force-dynamic";
export default async function DeparturesPage({
  searchParams,
}: {
  searchParams: Promise<{ stop?: string; date?: string; time?: string }>;
}) {
  const query = await searchParams;
  const provider = new ProviderRegistry().getProvider();
  const [stops, routes] = await Promise.all([
    provider.getStops(),
    provider.getRoutes(),
  ]);
  const selected = stops.find((stop) => stop.id === query.stop) ?? stops[0];
  const now = pragueDeparture(new Date());
  const date =
    query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date)
      ? query.date
      : now.date;
  const time =
    query.time && Number.isFinite(parseDepartureTime(query.time))
      ? query.time
      : now.time;
  let trips: Awaited<ReturnType<typeof provider.getTrips>> = [];
  let unavailable = false;
  try {
    trips = await provider.getTrips(date);
  } catch {
    unavailable = true;
  }
  const rows = trips
    .flatMap((trip) => {
      const call = trip.stopTimes.find((item) => item.stopId === selected.id);
      const route = routes.find((item) => item.id === trip.routeId);
      if (
        !call ||
        call.departure === null ||
        call.departure < parseDepartureTime(time) ||
        !route
      )
        return [];
      const last = trip.stopTimes[trip.stopTimes.length - 1];
      const destination = stops.find((item) => item.id === last?.stopId)?.name;
      return destination
        ? [
            {
              id: call.id,
              time: call.departure,
              line: route.lineCode,
              mode: route.service.mode,
              destination,
            },
          ]
        : [];
    })
    .sort((a, b) => a.time - b.time || a.line.localeCompare(b.line, "cs"))
    .slice(0, 30);
  return (
    <div className="departures-screen">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        Odjezdy
      </h1>
      <p>
        Plánované odjezdy · fiktivní demonstrační data, bez živých informací.
      </p>
      <form className="departures-form" action="/odjezdy">
        <label>
          Zastávka
          <select name="stop" defaultValue={selected.id}>
            {stops.map((stop) => (
              <option key={stop.id} value={stop.id}>
                {stop.name}
              </option>
            ))}
          </select>
        </label>
        <button className="departure-submit" type="submit">
          Zobrazit odjezdy
        </button>
      </form>
      <section
        className="departure-results"
        key={JSON.stringify([selected.id, date, time])}
        aria-live="polite"
      >
        <h2>{selected.name}</h2>
        <p>
          {unavailable
            ? "Pro zvolené datum nejsou dostupné jízdní řády."
            : formatServiceDate(date) + " · čas v Praze"}
        </p>
        {!unavailable &&
          (rows.length ? (
            <ul className="departure-board">
              {rows.map((row) => (
                <li key={row.id}>
                  <time>{formatServiceMinute(row.time)}</time>
                  <span
                    className="departure-line"
                    data-mode={modeColor(row.mode)}
                  >
                    <ModeIcon mode={row.mode} />
                    {row.line}
                  </span>
                  <strong>{row.destination}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p>Pro zvolený čas nejsou další odjezdy.</p>
          ))}
      </section>
    </div>
  );
}
