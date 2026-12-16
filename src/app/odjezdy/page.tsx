import type { Metadata } from "next";
import { selectedNetwork } from "../../journeys/network-server";
import { PidDepartures } from "../../components/pid-departures";

import { demoBoard } from "../../journeys/demo-trip";
import { DepartureBoard } from "../../components/departure-board";
import { boardClock } from "../../journeys/scheduled-trip";
import {
  formatServiceDate,
  pragueDeparture,
  parseDepartureTime,
} from "../../journeys/time";
export const metadata: Metadata = { title: "Odjezdy" };
export const dynamic = "force-dynamic";
export default async function DeparturesPage({
  searchParams,
}: {
  searchParams: Promise<{
    network?: string;
    stop?: string;
    date?: string;
    time?: string;
  }>;
}) {
  const query = await searchParams;

  const network =
    query.network === "pid" || query.network === "demo"
      ? query.network
      : await selectedNetwork();
  const clock = boardClock(query.date, query.time);
  if (network === "pid")
    return <PidDepartures stop={query.stop} clock={clock} />;
  const now = pragueDeparture(new Date());
  const { date, time } =
    boardClock(
      query.date ?? now.date,
      Number.isFinite(parseDepartureTime(query.time ?? ""))
        ? query.time
        : now.time,
    ) ?? boardClock(now.date, now.time)!;
  const { stops, selected, unavailable, rows } = await demoBoard(query.stop, {
    date,
    time,
  });
  return (
    <div className="departures-screen">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        Odjezdy
      </h1>
      <p>
        Plánované odjezdy · fiktivní demonstrační data, bez živých informací.
      </p>
      <form className="departures-form" action="/odjezdy">
        <input type="hidden" name="network" value="demo" />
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
            <DepartureBoard
              rows={rows}
              context={{ network: "demo", stop: selected.id, date, time }}
            />
          ) : (
            <p>Pro zvolený čas nejsou další odjezdy.</p>
          ))}
      </section>
    </div>
  );
}
