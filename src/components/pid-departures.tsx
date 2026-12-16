import Link from "next/link";
import { getPidDepartureBoard } from "../journeys/pid-server";
import { pidUnavailable } from "../journeys/networks";
import { formatServiceDate } from "../journeys/time";
import { DepartureStopForm } from "./departure-stop-form";
import { DepartureBoard } from "./departure-board";
import type { BoardClock } from "../journeys/scheduled-trip";

export async function PidDepartures({
  stop,
  clock,
}: {
  stop?: string;
  clock?: BoardClock;
}) {
  const board = await getPidDepartureBoard(stop, clock);
  return (
    <div className="departures-screen">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        Odjezdy
      </h1>
      <p>Plánované odjezdy PID · bez živých informací.</p>
      {"stops" in board ? (
        <>
          <DepartureStopForm
            stops={board.stops}
            selected={board.selected}
            key={board.selected?.id}
          />
          {board.selected && (
            <section className="departure-results" aria-live="polite">
              <h2>{board.selected.name}</h2>
              <p>{formatServiceDate(board.date)} · čas v Praze</p>
              {board.status === "incomplete" ? (
                <p>Pro tento čas nejsou dostupné úplné jízdní řády PID.</p>
              ) : board.rows.length ? (
                <DepartureBoard
                  rows={board.rows}
                  context={{
                    network: "pid",
                    stop: board.selected.id,
                    date: board.date,
                    time: board.time,
                  }}
                />
              ) : (
                <p>Pro zvolený čas nejsou další odjezdy.</p>
              )}
            </section>
          )}
        </>
      ) : (
        <>
          <p role="status">
            {board.status === "stale"
              ? "Jízdní řády PID již nejsou aktuální."
              : pidUnavailable}
          </p>
          <Link className="live-link" href="/">
            Výběr dopravní sítě
          </Link>
        </>
      )}
    </div>
  );
}
