"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { networkForRoute, type PlannerNetwork } from "../journeys/networks";
import { DemoWarning } from "./demo-warning";

export function NetworkWarning({ preference }: { preference: PlannerNetwork }) {
  const path = usePathname();
  const search = useSearchParams();
  if (
    networkForRoute(
      path,
      new URLSearchParams(search ?? undefined),
      preference,
    ) === "demo"
  )
    return <DemoWarning />;
  if (path !== "/" || search?.has("from")) return null;
  return (
    <aside
      className="content-width pid-beta-notice"
      aria-label="Informace o síti PID"
    >
      <strong>PID Beta</strong> — Reálná data PID. Některé pěší přestupy se
      stále ověřují a bezbariérové trasování zatím není podporováno.
    </aside>
  );
}
