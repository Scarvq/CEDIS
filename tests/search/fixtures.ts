import { TransportProviderError } from "../../src/providers/errors";
import type {
  ITransportDataProvider,
  TripWithStopTimes,
} from "../../src/providers/types";
import type {
  Route,
  ServiceDate,
  Stop,
  StopId,
  TransferRule,
  TransportMode,
} from "../../src/transport/model";
import type { SearchQuery } from "../../src/search/types";

export const fixtureDate = "2027-02-08";
export const fixtureProvenance = {
  kind: "fictional",
  sourceId: "source:cedis-demo",
} as const;

type FixtureCall = readonly [
  stopId: StopId,
  arrival: number | null,
  departure: number | null,
];
type FixtureService = {
  readonly key: string;
  readonly mode: TransportMode;
  readonly calls: readonly [FixtureCall, FixtureCall, ...FixtureCall[]];
  readonly date?: ServiceDate;
};

export const baseQuery: SearchQuery = {
  fromStopId: "stop:A",
  toStopId: "stop:Z",
  serviceDate: fixtureDate,
  departureFromMinutes: 480,
};

export function service(
  key: string,
  mode: TransportMode,
  calls: FixtureService["calls"],
  date?: ServiceDate,
): FixtureService {
  return { key, mode, calls, date };
}

export function direct(
  key: string,
  mode: TransportMode,
  from: StopId,
  departure: number,
  to: StopId,
  arrival: number,
): FixtureService {
  return service(key, mode, [
    [from, null, departure],
    [to, arrival, null],
  ]);
}

export function transferRule(minimumMinutes: number): TransferRule {
  return {
    id: "transfer:default",
    scope: { kind: "same-stop-default" },
    minimumMinutes,
    provenance: fixtureProvenance,
  };
}

export function modeTransferRule(
  stopId: StopId,
  fromMode: TransportMode,
  toMode: TransportMode,
  minimumMinutes: number,
): TransferRule {
  return {
    id: `transfer:${stopId}:${fromMode}:${toMode}`,
    scope: { kind: "mode-pair-at-stop", stopId, fromMode, toMode },
    minimumMinutes,
    provenance: fixtureProvenance,
  };
}

interface Options {
  readonly rules?: readonly TransferRule[];
  readonly extraStops?: readonly StopId[];
}

// Test-only provider. Production callers construct JourneySearchEngine with its registry.
export function fixtureProvider(
  services: readonly FixtureService[],
  { rules = [transferRule(6)], extraStops = [] }: Options = {},
): ITransportDataProvider {
  const stopIds = new Set([
    ...extraStops,
    ...services.flatMap(({ calls }) => calls.map(([stopId]) => stopId)),
  ]);
  const stops: Stop[] = [...stopIds].map((id) => ({
    id,
    name: id,
    latitude: 0,
    longitude: 0,
    modes: ["rail", "bus", "tram"],
    provenance: fixtureProvenance,
  }));
  const routes: Route[] = services.map(
    ({ key, mode, calls: [first, second, ...rest] }) => ({
      id: `route:${key}`,
      lineCode: key,
      direction: "forward",
      service:
        mode === "rail"
          ? { mode, category: "regional", corridor: "A" }
          : mode === "bus"
            ? { mode, category: "regional" }
            : { mode, category: "city" },
      stopIds: [first[0], second[0], ...rest.map(([stopId]) => stopId)],
      provenance: fixtureProvenance,
    }),
  );
  const trips: TripWithStopTimes[] = services.map(
    ({ key, calls, date = fixtureDate }) => ({
      id: `trip:${key}`,
      routeId: `route:${key}`,
      calendarId: "calendar:fixture",
      serviceDate: date,
      provenance: fixtureProvenance,
      stopTimes: calls.map(([stopId, arrival, departure], sequence) => ({
        id: `call:${key}:${sequence}`,
        tripId: `trip:${key}`,
        sequence,
        stopId,
        arrival,
        departure,
        provenance: fixtureProvenance,
      })),
    }),
  );

  return {
    isEnabled: () => true,
    isFictional: () => true,
    getSourceInfo: () => ({
      providerId: "fixture",
      regionName: "Routing test fixture",
      kind: "fictional",
      sourceId: fixtureProvenance.sourceId,
      sourceVersion: 1,
      documentation: "tests/search/fixtures.ts",
    }),
    getRegionInfo: async () => ({
      id: "region:fixture",
      name: "Routing test fixture",
      timeZone: "Europe/Prague",
      provenance: fixtureProvenance,
    }),
    getStops: async () => stops,
    getStopById: async (id) => stops.find((stop) => stop.id === id),
    getRoutes: async () => routes,
    getRouteById: async (id) => routes.find((route) => route.id === id),
    getTrips: async (date) => {
      if (date !== fixtureDate)
        throw new TransportProviderError("INVALID_SERVICE_DATE");
      return trips;
    },
    getTripsByRouteId: async (id) =>
      trips.filter((trip) => trip.routeId === id),
    getDeparturesFromStop: async () => {
      throw new Error("Routing fixture exposes trips through getTrips.");
    },
    getTransferRules: async () => rules,
  };
}
