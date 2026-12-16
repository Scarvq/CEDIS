import { isPidMode, type PlannerNetwork } from "./networks";
import { validPidPlace } from "./validate";
import type {
  PidSearchSuccess,
  PidStopCatalogResponse,
} from "./passenger-contract";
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

export function isPidCatalog(value: unknown): value is PidStopCatalogResponse {
  return (
    isRecord(value) &&
    value.ok === true &&
    value.fictional === false &&
    (value.health === "ready" || value.health === "degraded") &&
    isRecord(value.calendar) &&
    validServiceDate(value.calendar.startDate) &&
    validServiceDate(value.calendar.endDate) &&
    value.calendar.startDate <= value.calendar.endDate &&
    Array.isArray(value.stops) &&
    value.stops.every(
      (stop: unknown) =>
        isRecord(stop) &&
        validPidPlace(stop.id) &&
        typeof stop.name === "string" &&
        !!stop.name.trim() &&
        typeof stop.locality === "string" &&
        (stop.canonicalName === undefined ||
          typeof stop.canonicalName === "string") &&
        (stop.serviceCount === undefined ||
          (typeof stop.serviceCount === "number" &&
            Number.isFinite(stop.serviceCount) &&
            stop.serviceCount >= 0)) &&
        (stop.modes === undefined ||
          (Array.isArray(stop.modes) && stop.modes.every(isPidMode))),
    )
  );
}

const pidStop = (value: unknown) =>
  typeof value === "string" && value.startsWith("stop:pid:version:");
const pidMinute = (value: unknown) =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 0 &&
  // A 72-hour horizon plus the starting civil day can span a spring DST jump.
  value <= 4 * 24 * 60 + 60;

export function isPidSearchSuccess(value: unknown): value is PidSearchSuccess {
  return (
    isRecord(value) &&
    value.ok === true &&
    value.fictional === false &&
    isRecord(value.source) &&
    value.source.kind === "real" &&
    value.source.providerId === "pid" &&
    Array.isArray(value.connections) &&
    value.connections.length <= maxPlannerResults &&
    value.connections.every(
      (item: unknown) =>
        isRecord(item) &&
        item.fictional === false &&
        typeof item.id === "string" &&
        item.id.startsWith("journey:pid-") &&
        isRecord(item.source) &&
        item.source.providerId === "pid" &&
        item.source.kind === "real" &&
        isRecord(item.provenance) &&
        item.provenance.kind === "real" &&
        item.provenance.sourceId === "source:pid" &&
        isRecord(item.stopNames) &&
        Object.values(item.stopNames).every(
          (name) => typeof name === "string",
        ) &&
        pidStop(item.fromStopId) &&
        pidStop(item.toStopId) &&
        validServiceDate(item.serviceDate) &&
        pidMinute(item.departure) &&
        pidMinute(item.arrival) &&
        pidMinute(item.durationMinutes) &&
        Array.isArray(item.legs) &&
        item.legs.length >= 1 &&
        item.legs.length <= 4 &&
        item.legs.every(
          (leg: unknown) =>
            isRecord(leg) &&
            isPidMode(leg.mode) &&
            typeof leg.lineCode === "string" &&
            typeof leg.tripId === "string" &&
            typeof leg.routeId === "string" &&
            isRecord(leg.boarding) &&
            pidStop(leg.boarding.stopId) &&
            pidMinute(leg.boarding.departure) &&
            isRecord(leg.alighting) &&
            pidStop(leg.alighting.stopId) &&
            pidMinute(leg.alighting.arrival) &&
            Array.isArray(leg.intermediateStops) &&
            leg.intermediateStops.every(
              (call: unknown) =>
                isRecord(call) &&
                typeof call.id === "string" &&
                pidStop(call.stopId) &&
                (call.arrival === null || pidMinute(call.arrival)) &&
                (call.departure === null || pidMinute(call.departure)),
            ),
        ) &&
        Array.isArray(item.transfers) &&
        item.transferCount === item.transfers.length &&
        item.transfers.length === item.legs.length - 1 &&
        item.transfers.every(
          (transfer: unknown) =>
            isRecord(transfer) &&
            pidStop(transfer.stopId) &&
            pidStop(transfer.boardingStopId) &&
            pidMinute(transfer.arrival) &&
            pidMinute(transfer.departure) &&
            typeof transfer.fromTripId === "string" &&
            typeof transfer.toTripId === "string" &&
            pidMinute(transfer.waitMinutes) &&
            pidMinute(transfer.minimumMinutes) &&
            (transfer.walkingMinutes === undefined ||
              pidMinute(transfer.walkingMinutes)),
        ),
    )
  );
}

export function readPlannerFailure(value: unknown, network: PlannerNetwork) {
  const failure = readApiFailure(value);
  if (
    network !== "pid" ||
    !failure ||
    !isRecord(value) ||
    !isRecord(value.error) ||
    typeof value.error.message !== "string"
  )
    return failure;
  return {
    ...failure,
    error: { ...failure.error, message: value.error.message },
  };
}
