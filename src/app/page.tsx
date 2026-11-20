import type { Metadata } from "next";
import Link from "next/link";
import { LogoMark } from "../components/logo-mark";
import { PlannerPreview } from "../components/planner-preview";
import { messages } from "../i18n";
import { RecentRoutes, SavedCards } from "./_planner/saved-preview";

const { app, navigation, planner } = messages;
export const metadata: Metadata = { title: planner.title + " | " + app.name };

export default function PlannerPage() {
  return (
    <div className="home">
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
      <div className="home-grid">
        <div>
          <h1 id="hlavni-obsah" tabIndex={-1}>
            {planner.title}
          </h1>
          <PlannerPreview />
        </div>
        <aside className="home-library">
          <section aria-labelledby="saved-title">
            <div className="section-heading">
              <h2 id="saved-title">{planner.saved}</h2>
              <Link href="/ulozene">{planner.all}</Link>
            </div>
            <SavedCards />
          </section>
          <section aria-labelledby="recent-title">
            <h2 className="section-heading" id="recent-title">
              {planner.recent}
            </h2>
            <RecentRoutes />
          </section>
        </aside>
      </div>
    </div>
  );
}
