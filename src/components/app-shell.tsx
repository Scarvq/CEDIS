import type { ReactNode } from "react";
import { messages } from "../i18n";
import { DemoWarning } from "./demo-warning";
import { SiteNavigation } from "./site-navigation";
import { PlannerHistoryProvider } from "./planner-history";
import { RouteTransition } from "./route-transition";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-frame">
      <a className="skip-link" href="#hlavni-obsah">
        {messages.navigation.skipLink}
      </a>
      <DemoWarning />
      <main className="content-width page-content">
        <PlannerHistoryProvider>
          <RouteTransition>{children}</RouteTransition>
        </PlannerHistoryProvider>
      </main>
      <SiteNavigation />
    </div>
  );
}
