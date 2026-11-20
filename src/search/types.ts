import type { TransportSourceInfo } from "../providers/types";
import type {
  LocalMinute,
  RouteId,
  ServiceDate,
  StopId,
  StopTime,
  TransportMode,
  Trip,
  TripId,
} from "../transport/model";

export interface SearchQuery {
  readonly fromStopId: StopId;
  readonly toStopId: StopId;
  readonly serviceDate: string;
  readonly departureFromMinutes: LocalMinute;
  readonly maxTransfers?: number;
  readonly maxResults?: number;
  readonly allowedModes?: readonly TransportMode[];
}

export interface JourneyLeg {
  readonly mode: TransportMode;
  readonly routeId: RouteId;
  readonly lineCode: string;
  readonly tripId: TripId;
  readonly boarding: {
    readonly stopId: StopId;
    readonly departure: LocalMinute;
  };
  readonly alighting: {
    readonly stopId: StopId;
    readonly arrival: LocalMinute;
  };
  readonly intermediateStops: readonly StopTime[];
}

export interface JourneyTransfer {
  readonly stopId: StopId;
  readonly arrival: LocalMinute;
  readonly departure: LocalMinute;
  readonly waitMinutes: number;
  readonly minimumMinutes: number;
  readonly fromTripId: TripId;
  readonly toTripId: TripId;
}

export interface JourneyConnection {
  readonly id: `journey:${string}`;
  readonly fromStopId: StopId;
  readonly toStopId: StopId;
  readonly serviceDate: ServiceDate;
  readonly departure: LocalMinute;
  readonly arrival: LocalMinute;
  readonly durationMinutes: number;
  readonly transferCount: number;
  readonly legs: readonly JourneyLeg[];
  readonly transfers: readonly JourneyTransfer[];
  readonly fictional: true;
  readonly source: TransportSourceInfo;
  readonly provenance: Trip["provenance"];
}
