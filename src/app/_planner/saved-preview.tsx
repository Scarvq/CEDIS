import Link from "next/link";
import { Icon } from "../../components/icon";
import { messages } from "../../i18n";
import { formatDuration, formatPreviewDate } from "./format-preview";
import { previewJourneys, savedJourney } from "./preview-journeys";

const saved = [
  { label: messages.planner.home, journey: previewJourneys[0] },
  { label: messages.planner.work, journey: savedJourney },
];

export function SavedCards() {
  return (
    <div className="saved-grid">
      {saved.map(({ label, journey }) => {
        const first = journey.legs[0];
        const last = journey.legs[journey.legs.length - 1];
        return (
          <Link
            className="saved-card surface"
            key={journey.id}
            href={"/spojeni/" + journey.id}
          >
            <strong>{label}</strong>
            <span>
              {first.from.name} → {last.to.name}
            </span>
            <span className="saved-card__service" data-mode={first.mode}>
              <Icon name={first.mode} />
              {first.line} · {formatDuration(first.from.time, last.to.time)}
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export function RecentRoutes() {
  return (
    <ul className="recent-routes" role="list">
      {saved.map(({ journey }) => {
        const first = journey.legs[0];
        const last = journey.legs[journey.legs.length - 1];
        return (
          <li key={journey.id}>
            <Link href={"/spojeni/" + journey.id}>
              <Icon name="clock" />
              <span>
                {first.from.name} → {last.to.name}
              </span>
              <time dateTime={first.from.time.toISOString()}>
                {formatPreviewDate(first.from.time)}
              </time>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
