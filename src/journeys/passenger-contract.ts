import type {
  JourneyConnection,
  JourneyLeg,
  JourneyTransfer,
  SearchQuery,
} from "../search/types";
import type { RouteId, StopId, StopTimeId, TripId } from "../transport/model";
import type { PlannerNetwork, PidMode } from "./networks";
import type { StopCatalog, JourneySearchSuccess } from "./contract";

export interface PidSearchQuery extends Omit<SearchQuery, "allowedModes"> {
  readonly network: "pid";
  readonly allowedModes?: readonly PidMode[];
}

export type PlannerQuery = SearchQuery | PidSearchQuery;
export const queryNetwork = (query: PlannerQuery): PlannerNetwork =>
  "network" in query ? query.network : "demo";

export interface PidJourneyLeg extends Omit<
  JourneyLeg,
  "mode" | "intermediateStops"
> {
  readonly mode: PidMode;
  readonly headsign?: string;
  readonly boarding: JourneyLeg["boarding"] & {
    readonly platform?: string;
    readonly requestStop?: boolean;
  };
  readonly alighting: JourneyLeg["alighting"] & {
    readonly platform?: string;
    readonly requestStop?: boolean;
  };
  readonly intermediateStops: readonly {
    readonly id: StopTimeId;
    readonly stopId: StopId;
    readonly arrival: number | null;
    readonly departure: number | null;
  }[];
}
export interface PidJourneyTransfer extends JourneyTransfer {
  readonly boardingStopId: StopId;
  readonly walkingMinutes?: number;
}
export interface PidConnection extends Omit<
  JourneyConnection,
  "fictional" | "provenance" | "legs" | "transfers"
> {
  readonly fictional: false;
  readonly legs: readonly PidJourneyLeg[];
  readonly transfers: readonly PidJourneyTransfer[];
  readonly provenance: {
    readonly kind: "real";
    readonly sourceId: "source:pid";
  };
  readonly stopNames: Readonly<Record<StopId, string>>;
}

export type PlannerConnection = JourneyConnection | PidConnection;
export type PlannerLeg = JourneyLeg | PidJourneyLeg;
export type PlannerTransfer = JourneyTransfer | PidJourneyTransfer;
export type PlannerCatalog = StopCatalog | PidStopCatalogResponse;
export interface PidStopCatalogResponse extends Omit<StopCatalog, "fictional"> {
  readonly fictional: false;
  readonly health: "ready" | "degraded";
}
export interface PidSearchSuccess extends Omit<
  JourneySearchSuccess,
  "fictional" | "connections"
> {
  readonly fictional: false;
  readonly connections: readonly PidConnection[];
  readonly continuation?: string;
  readonly reason?: "unreachable-network" | "no-service-within-horizon";
}

export interface ScheduledPidDeparture {
  readonly id: string;
  readonly routeId: RouteId;
  readonly tripId?: TripId;
  readonly line: string;
  readonly mode: PidMode;
  readonly time: number;
  readonly destination: string;
  readonly platform?: string;
  readonly requestStop?: boolean;
}
