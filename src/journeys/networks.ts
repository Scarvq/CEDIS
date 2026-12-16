import type { NetworkMode } from "../transport/network";

export const networkCookie = "cedis-network";
export type PlannerNetwork = "pid" | "demo";
export const networkNames = {
  pid: "PID · Praha a Středočeský kraj",
  demo: "Demonstrační region CEDIS",
} as const;
export const pidModes = [
  "metro",
  "tram",
  "bus",
  "trolleybus",
  "ferry",
  "funicular",
] as const satisfies readonly NetworkMode[];
export const demoModes = ["rail", "bus", "tram"] as const;
export type PidMode = (typeof pidModes)[number];
export type PlannerMode = PidMode | (typeof demoModes)[number];

export const modeLabels: Record<PlannerMode, string> = {
  rail: "Vlak",
  metro: "Metro",
  tram: "Tramvaj",
  bus: "Autobus",
  trolleybus: "Trolejbus",
  ferry: "Přívoz",
  funicular: "Lanovka",
};
export const networkModes = { demo: demoModes, pid: pidModes } as const;

export const isPidMode = (value: unknown): value is PidMode =>
  pidModes.some((mode) => value === mode);

export function networkForRoute(
  path: string,
  search: URLSearchParams,
  preference: PlannerNetwork,
): PlannerNetwork {
  if (
    (path === "/" ||
      path === "/spojeni/detail" ||
      path === "/spojeni/detail/mapa") &&
    search.has("from")
  )
    return search.get("network") === "pid" ? "pid" : "demo";
  if (path === "/mapa" || path === "/odjezdy" || path === "/odjezdy/detail") {
    const network = search.get("network");
    if (network === "demo" || network === "pid") return network;
  }
  if (path === "/spojeni" || /^\/spojeni\/(?!detail)/.test(path)) return "demo";
  return preference;
}

export const pidUnavailable =
  "Jízdní řády PID teď nejsou dostupné. Zkuste to znovu nebo přepněte na demonstrační region.";

export const pidSource = {
  providerId: "pid",
  sourceId: "source:pid",
  kind: "real",
  regionName: networkNames.pid,
  documentation: "https://pid.cz/o-systemu/opendata/",
  attribution: "ROPID / Pražská integrovaná doprava (PID)",
  licensing: "CC BY 4.0",
} as const;
