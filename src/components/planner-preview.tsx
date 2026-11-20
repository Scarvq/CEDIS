import { messages } from "../i18n";

const { planner } = messages;

export function PlannerPreview() {
  return (
    <section className="preview-panel" aria-labelledby="preview-title">
      <h2 id="preview-title">{planner.previewTitle}</h2>
      <p className="preview-description" id="preview-description">
        {planner.previewDescription}
      </p>

      <fieldset
        className="preview-controls"
        disabled
        aria-describedby="preview-description"
      >
        <legend className="sr-only">{planner.previewTitle}</legend>
        <div className="stop-fields">
          <label className="stop-field">
            <span>{planner.origin.label}</span>
            <span className="stop-field__control">
              <span aria-hidden="true" className="stop-symbol" />
              <input type="text" placeholder={planner.origin.placeholder} />
            </span>
          </label>
          <label className="stop-field">
            <span>{planner.destination.label}</span>
            <span className="stop-field__control">
              <span
                aria-hidden="true"
                className="stop-symbol stop-symbol--destination"
              />
              <input
                type="text"
                placeholder={planner.destination.placeholder}
              />
            </span>
          </label>
        </div>
        <div className="preview-actions">
          <button className="preview-button" type="button">
            {planner.search}
          </button>
        </div>
      </fieldset>
    </section>
  );
}
