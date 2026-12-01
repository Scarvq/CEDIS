import {
  type ApiErrorCode,
  type JourneySearchRequest,
  type SearchField,
  maxPlannerResults,
  maxPlannerTransfers,
  operatingEnd,
  operatingStart,
  plannerModes,
  validServiceDate,
  validStopId,
} from "./contract";

const fields = new Set<SearchField>([
  "fromStopId",
  "toStopId",
  "serviceDate",
  "departureFromMinutes",
  "maxTransfers",
  "maxResults",
  "allowedModes",
]);

export class RequestFailure extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly field?: SearchField,
    readonly status = 400,
  ) {
    super(code);
  }
}

function integerInRange(
  value: unknown,
  min: number,
  max: number,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

export function parseQuery(body: unknown): JourneySearchRequest {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !fields.has(key as SearchField))
  )
    throw new RequestFailure("INVALID_REQUEST");

  const {
    fromStopId,
    toStopId,
    serviceDate,
    departureFromMinutes,
    maxTransfers,
    maxResults,
    allowedModes,
  } = body as Partial<Record<SearchField, unknown>>;
  if (!validStopId(fromStopId))
    throw new RequestFailure("INVALID_STOP_ID", "fromStopId");
  if (!validStopId(toStopId))
    throw new RequestFailure("INVALID_STOP_ID", "toStopId");
  if (fromStopId === toStopId)
    throw new RequestFailure("SAME_STOP", "toStopId");
  if (!validServiceDate(serviceDate))
    throw new RequestFailure("INVALID_DATE", "serviceDate");
  if (!integerInRange(departureFromMinutes, operatingStart, operatingEnd)) {
    throw new RequestFailure("INVALID_DEPARTURE_TIME", "departureFromMinutes");
  }
  if (
    maxTransfers !== undefined &&
    !integerInRange(maxTransfers, 0, maxPlannerTransfers)
  )
    throw new RequestFailure("INVALID_TRANSFER_LIMIT", "maxTransfers");
  if (
    maxResults !== undefined &&
    !integerInRange(maxResults, 1, maxPlannerResults)
  )
    throw new RequestFailure("INVALID_RESULT_LIMIT", "maxResults");
  if (
    allowedModes !== undefined &&
    (!Array.isArray(allowedModes) ||
      allowedModes.length === 0 ||
      allowedModes.some((mode) => !plannerModes.includes(mode)) ||
      new Set(allowedModes).size !== allowedModes.length)
  )
    throw new RequestFailure("INVALID_MODE", "allowedModes");

  return {
    fromStopId,
    toStopId,
    serviceDate,
    departureFromMinutes,
    maxTransfers,
    maxResults,
    allowedModes,
  };
}
