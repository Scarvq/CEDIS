import type { messages } from "../i18n";
import type { TransportSourceInfo } from "../providers/types";
import type { JourneyConnection, SearchQuery } from "../search/types";
import type { ServiceDate, StopId } from "../transport/model";

export type JourneySearchRequest = SearchQuery;
export type SearchField = keyof JourneySearchRequest;
export type ApiErrorCode = keyof typeof messages.operational.errors;

export interface ApiFailure {
  readonly ok: false;
  readonly error: {
    readonly code: ApiErrorCode;
    readonly message: string;
    readonly field?: SearchField;
  };
}

export interface JourneySearchSuccess {
  readonly ok: true;
  readonly fictional: true;
  readonly source: TransportSourceInfo;
  readonly connections: readonly JourneyConnection[];
}
export type JourneySearchResponse = JourneySearchSuccess | ApiFailure;

export interface PlannerStop {
  readonly id: StopId;
  readonly name: string;
  readonly locality?: string;
  readonly canonicalName?: string;
  readonly serviceCount?: number;
  readonly modes?: readonly import("./networks").PlannerMode[];
}

export interface StopCatalog {
  readonly ok: true;
  readonly fictional: true;
  readonly stops: readonly PlannerStop[];
  readonly calendar: {
    readonly startDate: ServiceDate;
    readonly endDate: ServiceDate;
  };
}
export type StopCatalogResponse = StopCatalog | ApiFailure;

export const plannerModes = ["rail", "bus", "tram"] as const;
export const operatingStart = 5 * 60;
export const operatingEnd = 22 * 60;
// An itinerary cannot revisit a stop. Two of the 16 stops are endpoints.
export const maxPlannerTransfers = 14;
export const maxPlannerResults = 20;

export function validStopId(value: unknown): value is StopId {
  return (
    typeof value === "string" &&
    /^stop:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(value)
  );
}

export function validServiceDate(value: unknown): value is ServiceDate {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value < "0001-01-01"
  )
    return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
