import type {
  CalendarId,
  DemoRecord,
  Direction,
  IsoWeekday,
  RouteId,
  ServiceDate,
  Stop,
  StopId,
  StopTime,
  TransferRuleId,
  TransportMode,
  Trip,
  TripId,
} from "./model";

export type AgencyId = `agency:${string}`;
export type ShapeId = `shape:${string}`;
export type StopGroupId = `stop-group:${string}`;

export interface RealRecord<Id> {
  readonly id: Id;
  readonly externalId: string;
  readonly provenance: { readonly kind: "real"; readonly sourceId: string };
}

export type NetworkMode =
  | TransportMode
  | "metro"
  | "ferry"
  | "cable-tram"
  | "aerial-lift"
  | "funicular"
  | "trolleybus"
  | "monorail"
  | "other";

export interface TransportAgency extends RealRecord<AgencyId> {
  readonly name: string;
  readonly website: string;
  readonly timeZone: string;
  readonly language?: string;
}

export interface NetworkStop extends RealRecord<StopId>, Pick<Stop, "name"> {
  readonly kind: "platform" | "station" | "entrance" | "node" | "boarding-area";
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly parentId?: StopId;
  readonly platform?: string;
  readonly fareZone?: string;
  readonly groupId?: StopGroupId;
  readonly modes: readonly NetworkMode[];
}

export interface StopGroup {
  readonly id: StopGroupId;
  readonly name: string;
  readonly stopIds: readonly StopId[];
  readonly latitude: number;
  readonly longitude: number;
  readonly modes: readonly NetworkMode[];
}

export interface NetworkRoute extends RealRecord<RouteId> {
  readonly agencyId: AgencyId;
  readonly lineCode: string;
  readonly name?: string;
  readonly mode: NetworkMode;
  readonly busService?: "city" | "regional";
  readonly replacementTransport?: boolean;
}

export interface NetworkTrip
  extends
    RealRecord<TripId>,
    Pick<Trip, "routeId" | "calendarId" | "serviceDate"> {
  readonly direction?: Direction;
  readonly shapeId?: ShapeId;
  readonly headsign?: string;
  readonly publicId?: string;
  readonly blockId?: string;
}

export type CallPermission = "regular" | "none" | "phone" | "coordinate";

export interface NetworkStopTime
  extends
    RealRecord<StopTime["id"]>,
    Omit<StopTime, keyof DemoRecord<unknown>> {
  readonly shapeDistance?: number;
  readonly arrivalSeconds: number | null;
  readonly departureSeconds: number | null;
  readonly pickup: CallPermission;
  readonly dropOff: CallPermission;
}

export interface NetworkServiceCalendar extends RealRecord<CalendarId> {
  readonly timeZone: string;
  readonly weekly?: {
    readonly startDate: ServiceDate;
    readonly endDate: ServiceDate;
    readonly weekdays: readonly IsoWeekday[];
  };
  readonly exceptions: readonly { date: ServiceDate; runs: boolean }[];
}

export interface RouteGeometry extends RealRecord<ShapeId> {
  readonly type: "LineString";
  readonly coordinates: readonly [longitude: number, latitude: number][];
  readonly distances: readonly (number | null)[];
}

export interface NetworkTransfer extends RealRecord<TransferRuleId> {
  readonly fromStopId?: StopId;
  readonly toStopId?: StopId;
  readonly fromRouteId?: RouteId;
  readonly toRouteId?: RouteId;
  readonly fromTripId?: TripId;
  readonly toTripId?: TripId;
  readonly policy:
    | "recommended"
    | "timed"
    | "minimum"
    | "prohibited"
    | "stay-onboard"
    | "reboard";
  readonly minimumSeconds?: number;
  readonly maximumWaitSeconds?: number;
}
