import type {
  Direction,
  ProviderSource,
  Route,
  Stop,
  StopId,
  TransferRule,
  TransportMode,
} from "../model";

export const demoSource = {
  id: "source:cedis-demo",
  kind: "fictional",
  name: "CEDIS Demo Region",
  version: 1,
} as const satisfies ProviderSource;

export const demoProvenance = {
  kind: demoSource.kind,
  sourceId: demoSource.id,
} as const;

const stopDefinitions = [
  ["HRA", "Hrádek", 49.562, 15.08, ["rail", "bus"]],
  ["HRZ", "Hrádek zastávka", 49.556, 15.14, ["rail"]],
  ["NBN", "Nový Brod, nádraží", 49.55, 15.2, ["rail", "bus", "tram"]],
  ["VLL", "Velín louky", 49.542, 15.27, ["rail"]],
  ["VEL", "Velín", 49.535, 15.34, ["rail"]],
  ["JAV", "Javorov", 49.68, 15.23, ["rail", "bus"]],
  ["JAL", "Javorov lípa", 49.62, 15.215, ["rail"]],
  ["LHM", "Lhotice most", 49.49, 15.175, ["rail"]],
  ["LHO", "Lhotice", 49.43, 15.16, ["rail", "bus"]],
  ["UDM", "Údolní mlýn", 49.51, 15.12, ["rail"]],
  ["STU", "Staré Údolí", 49.47, 15.05, ["rail", "bus"]],
  ["VEH", "Velín, hostinec", 49.536, 15.342, ["bus"]],
  ["NAM", "Nový Brod, náměstí", 49.554, 15.195, ["tram"]],
  ["NEM", "Nový Brod, nemocnice", 49.559, 15.188, ["tram"]],
  ["SID", "Nový Brod, sídliště", 49.565, 15.185, ["tram"]],
  ["PRU", "Nový Brod, průmyslová zóna", 49.542, 15.212, ["tram"]],
] as const satisfies readonly (readonly [
  string,
  string,
  number,
  number,
  readonly TransportMode[],
])[];

type StopKey = (typeof stopDefinitions)[number][0];
type StopSequence = readonly [StopKey, StopKey, ...StopKey[]];

function stopId(key: StopKey): StopId {
  return `stop:${key}`;
}

export const demoStops: readonly Stop[] = stopDefinitions.map(
  ([key, name, latitude, longitude, modes]) => ({
    id: stopId(key),
    name,
    latitude,
    longitude,
    modes,
    provenance: demoProvenance,
  }),
);

function defineRoute<Key extends string>(
  key: Key,
  lineCode: string,
  direction: Direction,
  service: Route["service"],
  [first, second, ...rest]: StopSequence,
): Route & { readonly id: `route:${Key}` } {
  return {
    id: `route:${key}` as const,
    lineCode,
    direction,
    service,
    stopIds: [stopId(first), stopId(second), ...rest.map(stopId)],
    provenance: demoProvenance,
  };
}

function railRoute<Key extends `R-${number}` | `S-${number}`>(
  key: Key,
  direction: Direction,
  corridor: "A" | "B" | "C",
  stops: StopSequence,
) {
  return defineRoute(
    key,
    key,
    direction,
    {
      mode: "rail",
      category: key.startsWith("R-") ? "regional" : "express",
      corridor,
    },
    stops,
  );
}

function surfaceRoute<
  Line extends `B-${number}` | `T-${number}`,
  Flag extends "f" | "r",
>(line: Line, flag: Flag, stops: StopSequence) {
  const service = line.startsWith("B-")
    ? ({ mode: "bus", category: "regional" } as const)
    : ({ mode: "tram", category: "city" } as const);

  return defineRoute(
    `${line}-${flag}` as const,
    line,
    flag === "f" ? "forward" : "reverse",
    service,
    stops,
  );
}

export const demoRoutes = [
  railRoute("R-101", "forward", "A", ["HRA", "HRZ", "NBN", "VLL", "VEL"]),
  railRoute("R-102", "reverse", "A", ["VEL", "VLL", "NBN", "HRZ", "HRA"]),
  railRoute("S-201", "forward", "A", ["HRA", "NBN", "VEL"]),
  railRoute("S-202", "reverse", "A", ["VEL", "NBN", "HRA"]),
  railRoute("R-301", "forward", "B", ["JAV", "JAL", "NBN", "LHM", "LHO"]),
  railRoute("R-302", "reverse", "B", ["LHO", "LHM", "NBN", "JAL", "JAV"]),
  railRoute("S-401", "forward", "B", ["JAV", "NBN", "LHO"]),
  railRoute("S-402", "reverse", "B", ["LHO", "NBN", "JAV"]),
  railRoute("R-501", "forward", "C", ["NBN", "UDM", "STU"]),
  railRoute("R-502", "reverse", "C", ["STU", "UDM", "NBN"]),
  railRoute("S-601", "forward", "C", ["NBN", "STU"]),
  railRoute("S-602", "reverse", "C", ["STU", "NBN"]),
  surfaceRoute("B-12", "f", ["HRA", "NBN", "LHO"]),
  surfaceRoute("B-12", "r", ["LHO", "NBN", "HRA"]),
  surfaceRoute("B-24", "f", ["JAV", "NBN", "VEH"]),
  surfaceRoute("B-24", "r", ["VEH", "NBN", "JAV"]),
  surfaceRoute("B-31", "f", ["NBN", "STU"]),
  surfaceRoute("B-31", "r", ["STU", "NBN"]),
  surfaceRoute("T-1", "f", ["NBN", "NAM", "NEM", "SID"]),
  surfaceRoute("T-1", "r", ["SID", "NEM", "NAM", "NBN"]),
  surfaceRoute("T-2", "f", ["NBN", "PRU", "SID"]),
  surfaceRoute("T-2", "r", ["SID", "PRU", "NBN"]),
] as const;

export type DemoRouteId = (typeof demoRoutes)[number]["id"];

const interchange = stopId("NBN");
const interchangeModes = ["rail", "bus", "tram"] as const;
const minimumTransferMinutes = 6;

export const demoTransferRules: readonly TransferRule[] = [
  {
    id: "transfer:same-stop-default",
    scope: { kind: "same-stop-default" },
    minimumMinutes: minimumTransferMinutes,
    provenance: demoProvenance,
  },
  ...interchangeModes.flatMap((fromMode) =>
    interchangeModes.map((toMode): TransferRule => ({
      id: `transfer:NBN:${fromMode}:${toMode}`,
      scope: {
        kind: "mode-pair-at-stop",
        stopId: interchange,
        fromMode,
        toMode,
      },
      minimumMinutes: minimumTransferMinutes,
      provenance: demoProvenance,
    })),
  ),
];
