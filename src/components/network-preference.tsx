"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { PlannerNetwork } from "../journeys/networks";

const NetworkPreference = createContext<PlannerNetwork>("demo");

export function NetworkPreferenceProvider({
  preference,
  children,
}: {
  preference: PlannerNetwork;
  children: ReactNode;
}) {
  return (
    <NetworkPreference.Provider value={preference}>
      {children}
    </NetworkPreference.Provider>
  );
}

export const useNetworkPreference = () => useContext(NetworkPreference);
