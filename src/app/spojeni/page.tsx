import type { Metadata } from "next";
import { Icon } from "../../components/icon";
import { ScreenHeader } from "../../components/screen-header";
import { messages } from "../../i18n";
import { formatLocalTime } from "../../i18n/format-time";
import { formatPreviewDate } from "../_planner/format-preview";
import { JourneyShowcase } from "../_planner/journey-showcase";
import {
  previewDeparture,
  previewEndpoints,
} from "../_planner/preview-journeys";

const { showcase, planner } = messages;
export const metadata: Metadata = { title: showcase.title };

export default function ResultsPage() {
  return (
    <div className="results-screen">
      <ScreenHeader
        backTo="/"
        title={previewEndpoints.origin + " → " + previewEndpoints.destination}
        subtitle={showcase.description}
      />
      <fieldset className="results-schedule" disabled>
        <legend className="sr-only">{planner.departureDate}</legend>
        <button type="button" aria-label={showcase.previousDate}>
          <Icon name="left" />
        </button>
        <button type="button">
          <Icon name="calendar" />
          {formatPreviewDate(previewDeparture)}
        </button>
        <button type="button" aria-label={showcase.nextDate}>
          <Icon name="right" />
        </button>
        <button
          type="button"
          aria-label={
            planner.departureTime + " " + formatLocalTime(previewDeparture)
          }
        >
          {formatLocalTime(previewDeparture)}
        </button>
      </fieldset>
      <JourneyShowcase />
    </div>
  );
}
