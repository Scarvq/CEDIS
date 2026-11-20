import { isRecord } from "../http/json";
import { messages } from "../i18n";
import {
  type ApiErrorCode,
  type ApiFailure,
  type JourneySearchSuccess,
  type SearchField,
  type StopCatalog,
  maxPlannerResults,
  plannerModes,
  validServiceDate,
  validStopId,
} from "./contract";

const errors = messages.operational.errors;
const fields = new Set<unknown>([
  "fromStopId",
  "toStopId",
  "serviceDate",
  "departureFromMinutes",
  "maxTransfers",
  "maxResults",
  "allowedModes",
]);

function fictionalSource(value: unknown) {
  return (
    isRecord(value) &&
    value.kind === "fictional" &&
    typeof value.providerId === "string" &&
    typeof value.sourceId === "string" &&
    typeof value.regionName === "string" &&
    typeof value.documentation === "string"
  );
}

function minute(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < 24 * 60
  );
}

function nullableMinute(value: unknown) {
  return value === null || minute(value);
}

function leg(value: unknown) {
  return (
    isRecord(value) &&
    plannerModes.some((mode) => mode === value.mode) &&
    typeof value.routeId === "string" &&
    typeof value.tripId === "string" &&
    typeof value.lineCode === "string" &&
    isRecord(value.boarding) &&
    validStopId(value.boarding.stopId) &&
    minute(value.boarding.departure) &&
    isRecord(value.alighting) &&
    validStopId(value.alighting.stopId) &&
    minute(value.alighting.arrival) &&
    value.alighting.arrival > value.boarding.departure &&
    Array.isArray(value.intermediateStops) &&
    value.intermediateStops.every(
      (call: unknown) =>
        isRecord(call) &&
        typeof call.id === "string" &&
        validStopId(call.stopId) &&
        nullableMinute(call.arrival) &&
        nullableMinute(call.departure),
    )
  );
}

function transfer(value: unknown) {
  return (
    isRecord(value) &&
    validStopId(value.stopId) &&
    minute(value.waitMinutes) &&
    minute(value.minimumMinutes) &&
    value.waitMinutes >= value.minimumMinutes &&
    minute(value.departure) &&
    minute(value.arrival) &&
    typeof value.fromTripId === "string" &&
    typeof value.toTripId === "string" &&
    value.departure - value.arrival === value.waitMinutes
  );
}

function connection(value: unknown) {
  return (
    isRecord(value) &&
    value.fictional === true &&
    fictionalSource(value.source) &&
    isRecord(value.provenance) &&
    value.provenance.kind === "fictional" &&
    typeof value.id === "string" &&
    value.id.startsWith("journey:") &&
    validStopId(value.fromStopId) &&
    validStopId(value.toStopId) &&
    validServiceDate(value.serviceDate) &&
    minute(value.departure) &&
    minute(value.arrival) &&
    value.arrival > value.departure &&
    value.durationMinutes === value.arrival - value.departure &&
    Array.isArray(value.legs) &&
    value.legs.length > 0 &&
    value.legs.every(leg) &&
    Array.isArray(value.transfers) &&
    value.transfers.every(transfer) &&
    value.transferCount === value.legs.length - 1 &&
    value.transferCount === value.transfers.length
  );
}

export function isSearchSuccess(value: unknown): value is JourneySearchSuccess {
  return (
    isRecord(value) &&
    value.ok === true &&
    value.fictional === true &&
    fictionalSource(value.source) &&
    Array.isArray(value.connections) &&
    value.connections.length <= maxPlannerResults &&
    value.connections.every(connection)
  );
}

export function isStopCatalog(value: unknown): value is StopCatalog {
  return (
    isRecord(value) &&
    value.ok === true &&
    value.fictional === true &&
    Array.isArray(value.stops) &&
    value.stops.length > 0 &&
    value.stops.every(
      (stop: unknown) =>
        isRecord(stop) &&
        validStopId(stop.id) &&
        typeof stop.name === "string" &&
        !!stop.name.trim(),
    ) &&
    new Set(value.stops.map((stop) => stop.id)).size === value.stops.length &&
    isRecord(value.calendar) &&
    validServiceDate(value.calendar.startDate) &&
    validServiceDate(value.calendar.endDate) &&
    value.calendar.startDate <= value.calendar.endDate
  );
}

export function readApiFailure(value: unknown): ApiFailure | undefined {
  if (
    !isRecord(value) ||
    value.ok !== false ||
    !isRecord(value.error) ||
    typeof value.error.code !== "string" ||
    !Object.hasOwn(errors, value.error.code)
  )
    return;
  const code = value.error.code as ApiErrorCode;
  const field = fields.has(value.error.field)
    ? (value.error.field as SearchField)
    : undefined;
  return { ok: false, error: { code, message: errors[code], field } };
}
