import type { Metadata } from "next";
import Link from "next/link";
import { Icon, type IconName } from "../../components/icon";
import { ThemeToggle } from "../../components/theme-toggle";
import { locale, messages } from "../../i18n";
import { formatDistance } from "../_planner/format-preview";

const { navigation, personal } = messages;
const options = [
  { ...personal.history, icon: "history" },
  { ...personal.payments, icon: "receipt" },
  { ...personal.methods, icon: "card" },
  { ...personal.stations, icon: "pin" },
  { ...personal.alerts, icon: "bell" },
] satisfies readonly { title: string; description: string; icon: IconName }[];
const counts = new Intl.NumberFormat(locale);

export const metadata: Metadata = { title: personal.title };

export default function PersonalPage() {
  return (
    <div className="personal-screen">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        {personal.title}
      </h1>
      <p className="live-gallery-note">{messages.operational.profileNotice}</p>
      <div className="personal-layout">
        <section className="profile-card surface" aria-label={personal.preview}>
          <div className="profile-card__identity">
            <span className="profile-avatar">
              <Icon name="person" />
            </span>
            <div>
              <h2>{personal.name}</h2>
              <p>{personal.email}</p>
            </div>
            <button type="button" disabled>
              {personal.edit}
            </button>
          </div>
          <dl className="profile-stats">
            <div>
              <dt>{personal.journeys}</dt>
              <dd>{counts.format(24)}</dd>
            </div>
            <div>
              <dt>{personal.distance}</dt>
              <dd>{formatDistance(1280)}</dd>
            </div>
            <div>
              <dt>{personal.countries}</dt>
              <dd>{counts.format(3)}</dd>
            </div>
          </dl>
          <p className="profile-caption">{personal.preview}</p>
        </section>
        <div className="profile-options surface">
          {options.map(({ title, description, icon }) => (
            <button key={title} type="button" disabled className="profile-row">
              <span className="profile-row__icon">
                <Icon name={icon} />
              </span>
              <span>
                <strong>{title}</strong>
                <span>{description}</span>
              </span>
              <Icon name="right" />
            </button>
          ))}
          <details className="profile-settings">
            <summary className="profile-row">
              <span className="profile-row__icon">
                <Icon name="sliders" />
              </span>
              <span>
                <strong>{personal.settings.title}</strong>
                <span>{personal.settings.description}</span>
              </span>
              <Icon name="down" />
            </summary>
            <div className="profile-settings__content">
              <p>
                {personal.language} · {personal.czech}
              </p>
              <ThemeToggle />
              <Link href="/o-cedis">{navigation.about}</Link>
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
