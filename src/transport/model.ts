export type TransportMode = "rail" | "bus" | "tram";
export type Direction = "forward" | "reverse";
export type StopId = `stop:${string}`;
export type RouteId = `route:${string}`;
export type TripId = `trip:${string}`;
export type StopTimeId = `call:${string}`;
export type CalendarId = `calendar:${string}`;
export type TransferRuleId = `transfer:${string}`;
export type ServiceDate = `${number}-${number}-${number}`;
export type LocalMinute = number;
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface ProviderSource {
  readonly id: "source:cedis-demo";
  readonly kind: "fictional";
  readonly name: "CEDIS Demo Region";
  readonly version: number;
}

export interface DemoRecord<Id> {
  readonly id: Id;
  readonly provenance: {
    readonly kind: "fictional";
    readonly sourceId: ProviderSource["id"];
  };
}

export interface Stop extends DemoRecord<StopId> {
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly modes: readonly TransportMode[];
}

export interface Route extends DemoRecord<RouteId> {
  readonly lineCode: string;
  readonly direction: Direction;
  readonly service:
    | {
        readonly mode: "rail";
        readonly category: "regional" | "express";
        readonly corridor: "A" | "B" | "C";
      }
    | { readonly mode: "bus"; readonly category: "regional" }
    | { readonly mode: "tram"; readonly category: "city" };
  readonly stopIds: readonly [StopId, StopId, ...StopId[]];
}

export interface ServiceCalendar extends DemoRecord<CalendarId> {
  readonly timeZone: "Europe/Prague";
  readonly startDate: ServiceDate;
  readonly endDate: ServiceDate;
  readonly weekdays: readonly IsoWeekday[];
}

export interface Trip extends DemoRecord<TripId> {
  readonly routeId: RouteId;
  readonly calendarId: CalendarId;
  readonly serviceDate: ServiceDate;
}

export interface StopTime extends DemoRecord<StopTimeId> {
  readonly tripId: TripId;
  readonly stopId: StopId;
  readonly sequence: number;
  readonly arrival: LocalMinute | null;
  readonly departure: LocalMinute | null;
}

export interface TransferRule extends DemoRecord<TransferRuleId> {
  readonly scope:
    | { readonly kind: "same-stop-default" }
    | {
        readonly kind: "mode-pair-at-stop";
        readonly stopId: StopId;
        readonly fromMode: TransportMode;
        readonly toMode: TransportMode;
      };
  readonly minimumMinutes: number;
}
