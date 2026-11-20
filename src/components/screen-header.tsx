import Link from "next/link";
import { messages } from "../i18n";
import { Icon } from "./icon";

export function ScreenHeader({
  title,
  subtitle,
  backTo,
}: {
  title: string;
  subtitle?: string;
  backTo: string;
}) {
  return (
    <header className="screen-header">
      <Link
        className="back-button"
        href={backTo}
        aria-label={messages.navigation.back}
      >
        <Icon name="left" />
      </Link>
      <div>
        <h1 id="hlavni-obsah" tabIndex={-1}>
          {title}
        </h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
    </header>
  );
}
