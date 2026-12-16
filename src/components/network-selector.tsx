"use client";

import { useRouter } from "next/navigation";

import {
  networkCookie,
  networkNames,
  type PlannerNetwork,
} from "../journeys/networks";

export function NetworkSelector({ network }: { network: PlannerNetwork }) {
  const router = useRouter();
  return (
    <label className="network-picker">
      <span>Dopravní síť</span>
      <select
        value={network}
        onChange={(event) => {
          const value = event.currentTarget.value;
          document.cookie =
            networkCookie +
            "=" +
            value +
            "; Path=/; Max-Age=31536000; SameSite=Lax" +
            (location.protocol === "https:" ? "; Secure" : "");
          router.refresh();
        }}
      >
        <option value="pid">{networkNames.pid}</option>
        <option value="demo">{networkNames.demo}</option>
      </select>
      {network === "pid" && <span className="network-beta">BETA</span>}
    </label>
  );
}
