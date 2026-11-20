import type { Metadata } from "next";
import Link from "next/link";
import { LogoMark } from "../components/logo-mark";
import { Icon } from "../components/icon";
import { JourneyPlanner } from "../components/journey-planner";
import { messages } from "../i18n";

const { app, navigation, planner } = messages;
export const metadata: Metadata = { title: planner.title + " | " + app.name };

export default function PlannerPage() {
  return (
    <div className="home home--operational">
      <header className="brand-bar">
        <Link className="wordmark" href="/o-cedis" title={navigation.about}>
          <LogoMark />
          {app.name}
        </Link>
        <span className="country-badge" aria-label={navigation.countryLabel}>
          {navigation.countries.map((country, index) => (
            <span key={country}>
              {index > 0 && <span aria-hidden="true"> · </span>}
              <b>{country}</b>
            </span>
          ))}
        </span>
      </header>
      <div className="planner-title-row">
        <h1 id="hlavni-obsah" tabIndex={-1}>
          {planner.title}
        </h1>
        <Link
          className="map-action region-map-link"
          href="/mapa"
          prefetch={false}
        >
          <Icon name="map" />
          {messages.maps.title}
        </Link>
      </div>
      <JourneyPlanner />
      <Link className="live-gallery-link" href="/spojeni">
        {messages.operational.gallery}
      </Link>
    </div>
  );
}
