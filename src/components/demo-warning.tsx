import { messages } from "../i18n";
import { Icon } from "./icon";

export function DemoWarning() {
  return (
    <aside className="demo-warning" aria-label={messages.warningLabel}>
      <div className="content-width demo-warning__content">
        <Icon name="warning" className="demo-warning__icon" />
        <p>{messages.warning}</p>
      </div>
    </aside>
  );
}
