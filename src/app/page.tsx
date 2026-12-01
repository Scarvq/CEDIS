import type { Metadata } from "next";
import Link from "next/link";
import { CedisWordmark } from "../components/cedis-wordmark";
import { DemoMapPreview } from "../components/demo-map-preview";
import { JourneyPlanner } from "../components/journey-planner";
import { messages } from "../i18n";

const { app, navigation, planner } = messages;
export const metadata: Metadata = { title: planner.title + " | " + app.name };

export default function PlannerPage() {
  return (
    <div className="home home--operational">
      <header className="brand-bar">
        <Link className="wordmark" href="/o-cedis" title={navigation.about}>
          <CedisWordmark />
        </Link>
      </header>
      <div className="planner-title-row">
        <h1 id="hlavni-obsah" tabIndex={-1}>
          {planner.title}
        </h1>
      </div>
      <JourneyPlanner mapPreview={<DemoMapPreview />} />
      <Link className="live-gallery-link" href="/spojeni">
        {messages.operational.gallery}
      </Link>
    </div>
  );
}
