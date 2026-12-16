import { useRef, useState, type PointerEvent } from "react";
import { formatJourneyMinute } from "../journeys/time";
import { messages } from "../i18n";
import type { PlannerConnection } from "../journeys/passenger-contract";
import type { StopId } from "../transport/model";
import { ModeIcon, OperationalTimeline } from "./operational-journey";

type SheetLevel = "collapsed" | "half" | "expanded";
const levels: readonly SheetLevel[] = ["collapsed", "half", "expanded"];

export function JourneySheet({
  connection,
  name,
}: {
  connection: PlannerConnection;
  name: (stopId: StopId) => string;
}) {
  const [level, setLevel] = useState<SheetLevel>("collapsed");
  const startY = useRef<number | null>(null);
  const dragged = useRef(false);

  function endDrag(event: PointerEvent<HTMLButtonElement>) {
    if (startY.current === null) return;
    const delta = event.clientY - startY.current;
    startY.current = null;
    if (Math.abs(delta) < 8) return;
    dragged.current = true;
    if (Math.abs(delta) < 35) return;
    const index = levels.indexOf(level);
    const steps = Math.abs(delta) >= 150 ? 2 : 1;
    setLevel(
      levels[Math.max(0, Math.min(2, index + (delta < 0 ? steps : -steps)))],
    );
  }

  return (
    <section
      className="journey-sheet"
      data-level={level}
      aria-label="Přehled spojení"
    >
      <button
        type="button"
        className="journey-sheet__handle"
        aria-expanded={level !== "collapsed"}
        aria-controls="journey-sheet-content"
        aria-label={
          level === "expanded"
            ? "Sbalit přehled spojení"
            : "Rozbalit přehled spojení"
        }
        onPointerDown={(event) => {
          startY.current = event.clientY;
          dragged.current = false;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={endDrag}
        onPointerCancel={() => {
          startY.current = null;
        }}
        onClick={() => {
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          setLevel(
            level === "expanded"
              ? "collapsed"
              : levels[levels.indexOf(level) + 1],
          );
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            setLevel(
              levels[
                Math.max(
                  0,
                  Math.min(
                    2,
                    levels.indexOf(level) + (event.key === "ArrowUp" ? 1 : -1),
                  ),
                )
              ],
            );
          }
        }}
      >
        <span aria-hidden="true" />
      </button>
      <div className="journey-sheet__body">
        <div className="journey-sheet__summary">
          <div className="journey-sheet__lines">
            {connection.legs.map((leg) => (
              <span className="live-line" data-mode={leg.mode} key={leg.tripId}>
                <ModeIcon mode={leg.mode} /> {leg.lineCode}
              </span>
            ))}
            <span>
              {connection.durationMinutes} {messages.operational.minutes}
            </span>
          </div>
          <p>
            <strong>{formatJourneyMinute(connection.departure)}</strong>{" "}
            {name(connection.fromStopId)}
          </p>
          <p>
            <strong>{formatJourneyMinute(connection.arrival)}</strong>{" "}
            {name(connection.toStopId)}
          </p>
        </div>
        <div
          id="journey-sheet-content"
          className="journey-sheet__content"
          hidden={level === "collapsed"}
        >
          {level === "half" ? (
            <p>
              {connection.transferCount === 0
                ? messages.operational.direct
                : connection.transferCount +
                  " " +
                  (connection.transferCount === 1
                    ? messages.operational.transfersOne
                    : connection.transferCount <= 4
                      ? messages.operational.transfersFew
                      : messages.operational.transfersMany)}
            </p>
          ) : level === "expanded" ? (
            <OperationalTimeline connection={connection} name={name} />
          ) : null}
        </div>
      </div>
    </section>
  );
}
