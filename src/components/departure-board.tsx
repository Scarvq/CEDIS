import { formatJourneyMinute } from "../journeys/time";
import {
  departureHref,
  type BoardContext,
  type DepartureRow,
} from "../journeys/scheduled-trip";
import { ModeIcon, modeColor } from "./operational-journey";
import { Icon } from "./icon";
import { BoardList } from "./departure-navigation";

export function DepartureBoard({
  context,
  rows,
}: {
  context: BoardContext;
  rows: readonly DepartureRow[];
}) {
  return (
    <BoardList href={departureHref(context)}>
      {rows.map((row) => (
        <li key={row.id}>
          <a href={departureHref(context, row.id)} id={"departure-" + row.id}>
            <time>
              <span className="sr-only">Plánovaný odjezd </span>
              {formatJourneyMinute(row.time)}
            </time>
            <span className="departure-line" data-mode={modeColor(row.mode)}>
              <ModeIcon mode={row.mode} />
              {row.line}
            </span>
            <strong>
              {row.destination}
              {(row.platform || row.requestStop) && (
                <small className="planner-stop__locality">
                  {[
                    row.platform && "Nástupiště " + row.platform,
                    row.requestStop && "Na znamení",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              )}
            </strong>
            <Icon name="right" />
          </a>
        </li>
      ))}
    </BoardList>
  );
}
