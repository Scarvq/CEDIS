import Link from "next/link";
import { messages } from "../i18n";
import { formatLocalTime } from "../i18n/format-time";
import { formatPreviewDate } from "../app/_planner/format-preview";
import {
  previewDeparture,
  previewEndpoints,
  type TransportMode,
} from "../app/_planner/preview-journeys";
import { Icon } from "./icon";

const { planner, transport } = messages;
const modes: readonly TransportMode[] = ["train", "bus", "trolley", "tram"];

export function PlannerPreview() {
  return (
    <section className="search-panel" aria-labelledby="preview-title">
      <h2 className="sr-only" id="preview-title">
        {planner.previewTitle}
      </h2>
      <fieldset
        className="search-controls"
        disabled
        aria-describedby="preview-description"
      >
        <legend className="sr-only">{planner.previewTitle}</legend>
        <div className="stop-fields">
          <span aria-hidden="true" className="stop-fields__track">
            <i />
            <i />
          </span>
          <label className="stop-field">
            <span>{planner.origin}</span>
            <input type="text" value={previewEndpoints.origin} readOnly />
          </label>
          <label className="stop-field">
            <span>{planner.destination}</span>
            <input type="text" value={previewEndpoints.destination} readOnly />
          </label>
          <button
            className="swap-button"
            type="button"
            aria-label={planner.swap}
          >
            <Icon name="swap" />
          </button>
        </div>
        <div className="schedule-fields">
          <button
            type="button"
            aria-label={
              planner.departureDate + " " + formatPreviewDate(previewDeparture)
            }
          >
            <Icon name="calendar" /> {formatPreviewDate(previewDeparture)}
          </button>
          <button type="button">
            <span>{planner.departureTime}</span>{" "}
            <strong>{formatLocalTime(previewDeparture)}</strong>
          </button>
        </div>
        <fieldset className="mode-options" disabled>
          <legend className="sr-only">{planner.modes}</legend>
          <div className="mode-options__choices">
            {modes.map((mode, index) => (
              <label key={mode} className="mode-choice" data-mode={mode}>
                <input
                  type="checkbox"
                  className="sr-only"
                  defaultChecked={index < 3}
                />
                <span className="sr-only">{transport[mode]}</span>
                <Icon name={mode} />
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>
      <Link className="showcase-link" href="/spojeni">
        {planner.showcase}
      </Link>
      <div className="search-note">
        <button type="button" disabled aria-describedby="preview-description">
          {planner.search}
        </button>
        <p id="preview-description">{planner.previewDescription}</p>
      </div>
    </section>
  );
}
