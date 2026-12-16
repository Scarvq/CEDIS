import { Suspense, type ReactNode } from "react";
import { messages } from "../i18n";
import { NetworkPreferenceProvider } from "./network-preference";
import { NetworkWarning } from "./network-warning";
import type { PlannerNetwork } from "../journeys/networks";
import { SiteNavigation } from "./site-navigation";
import { PlannerHistoryProvider } from "./planner-history";
import { RouteTransition } from "./route-transition";

export function AppShell({
  children,
  preference = "demo",
}: {
  children: ReactNode;
  preference?: PlannerNetwork;
}) {
  return (
    <div className="app-frame">
      <a className="skip-link" href="#hlavni-obsah">
        {messages.navigation.skipLink}
      </a>
      <Suspense fallback={null}>
        <NetworkWarning preference={preference} />
      </Suspense>
      <main className="content-width page-content">
        <PlannerHistoryProvider>
          <NetworkPreferenceProvider preference={preference}>
            <RouteTransition>{children}</RouteTransition>
          </NetworkPreferenceProvider>
        </PlannerHistoryProvider>
      </main>
      <SiteNavigation />
    </div>
  );
}
