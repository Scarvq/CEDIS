"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type {
  PlannerCatalog,
  PlannerConnection,
} from "../journeys/passenger-contract";

interface SearchSnapshot {
  continuation?: string;
  catalog: PlannerCatalog;
  connections: readonly PlannerConnection[];
}

function createPlannerHistory() {
  const snapshots = new Map<string, SearchSnapshot>();
  let pendingDetail: { detail: string; results: string } | undefined;

  return {
    read: (href: string) => snapshots.get(href),
    remember(href: string, snapshot: SearchSnapshot) {
      snapshots.delete(href);
      snapshots.set(href, snapshot);
      const oldest = snapshots.keys().next().value;
      if (oldest !== undefined && snapshots.size > 12) snapshots.delete(oldest);
    },
    openDetail(detail: string, results: string) {
      pendingDetail = { detail, results };
    },
    recordArrival(href: string) {
      const expected = pendingDetail;
      pendingDetail = undefined;
      if (expected?.detail === href) {
        history.replaceState(
          { ...history.state, cedisBackToResults: expected.results },
          "",
        );
      }
    },
  };
}

const PlannerHistory = createContext<ReturnType<
  typeof createPlannerHistory
> | null>(null);

export function PlannerHistoryProvider({ children }: { children: ReactNode }) {
  const [plannerHistory] = useState(createPlannerHistory);
  return (
    <PlannerHistory.Provider value={plannerHistory}>
      {children}
    </PlannerHistory.Provider>
  );
}

export function usePlannerHistory() {
  return useContext(PlannerHistory);
}
