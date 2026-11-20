import { messages } from "../i18n";

export function DemoWarning() {
  return (
    <aside className="demo-warning" aria-label={messages.warningLabel}>
      <div className="demo-warning__content">
        <svg
          aria-hidden="true"
          className="demo-warning__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M10.4 4.5a1.85 1.85 0 0 1 3.2 0l7.3 12.7a1.85 1.85 0 0 1-1.6 2.8H4.7a1.85 1.85 0 0 1-1.6-2.8z" />
          <path d="M12 9v3.5M12 16h.01" />
        </svg>
        <p>{messages.warning}</p>
      </div>
    </aside>
  );
}
