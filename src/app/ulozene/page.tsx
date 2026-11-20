import type { Metadata } from "next";
import { messages } from "../../i18n";
import { RecentRoutes, SavedCards } from "../_planner/saved-preview";

const { planner, navigation } = messages;
export const metadata: Metadata = { title: navigation.saved };

export default function SavedPage() {
  return (
    <div className="saved-screen">
      <h1 id="hlavni-obsah" tabIndex={-1}>
        {navigation.saved}
      </h1>
      <p className="live-gallery-note">{messages.operational.savedNotice}</p>
      <SavedCards />
      <section aria-labelledby="recent-title">
        <h2 className="section-heading" id="recent-title">
          {planner.recent}
        </h2>
        <RecentRoutes />
      </section>
    </div>
  );
}
