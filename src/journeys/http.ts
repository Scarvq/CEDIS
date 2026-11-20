import { messages } from "../i18n";
import type { TransportSourceInfo } from "../providers/types";
import { JourneySearchError } from "../search/errors";
import type { JourneyConnection } from "../search/types";
import type { StopId } from "../transport/model";
import {
  type ApiErrorCode,
  type ApiFailure,
  type JourneySearchRequest,
  type JourneySearchSuccess,
  type SearchField,
  maxPlannerResults,
  maxPlannerTransfers,
  operatingEnd,
  operatingStart,
  plannerModes,
  validServiceDate,
} from "./contract";

const maxBodyBytes = 4096;
const fields = new Set<SearchField>([
  "fromStopId",
  "toStopId",
  "serviceDate",
  "departureFromMinutes",
  "maxTransfers",
  "maxResults",
  "allowedModes",
]);

interface SearchDependencies {
  readonly source: () => TransportSourceInfo;
  readonly search: (
    query: JourneySearchRequest,
  ) => Promise<readonly JourneyConnection[]>;
}

class RequestFailure extends Error {
  constructor(
    readonly code: ApiErrorCode,
    readonly field?: SearchField,
    readonly status = 400,
  ) {
    super(code);
  }
}

export function apiFailure(
  code: ApiErrorCode,
  status: number,
  field?: SearchField,
) {
  const body: ApiFailure = {
    ok: false,
    error: {
      code,
      message: messages.operational.errors[code],
      ...(field && { field }),
    },
  };
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function readBody(request: Request): Promise<unknown> {
  const mediaType = request.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (mediaType !== "application/json" || !request.body)
    throw new RequestFailure("INVALID_JSON");
  const length = request.headers.get("content-length");
  if (length !== null && Number(length) > maxBodyBytes)
    throw new RequestFailure("BODY_TOO_LARGE");

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) {
        void reader.cancel().catch(() => undefined);
        throw new RequestFailure("BODY_TOO_LARGE");
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof RequestFailure) throw error;
    throw new RequestFailure("INVALID_JSON");
  } finally {
    reader.releaseLock();
  }
}

function stopId(value: unknown): value is StopId {
  return (
    typeof value === "string" &&
    /^stop:[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(value)
  );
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

function parseQuery(body: unknown): JourneySearchRequest {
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
  if (!stopId(fromStopId))
    throw new RequestFailure("INVALID_STOP_ID", "fromStopId");
  if (!stopId(toStopId))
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

export async function handleJourneySearch(
  request: Request,
  dependencies: SearchDependencies,
) {
  try {
    const query = parseQuery(await readBody(request));
    const source = dependencies.source();
    if (source.kind !== "fictional")
      return apiFailure("PROVIDER_UNAVAILABLE", 503);
    const connections = await dependencies.search(query);
    if (
      connections.some(
        (connection) =>
          connection.fictional !== true ||
          connection.source.kind !== "fictional" ||
          connection.source.providerId !== source.providerId ||
          connection.provenance.kind !== "fictional" ||
          connection.provenance.sourceId !== source.sourceId,
      )
    )
      return apiFailure("PROVIDER_UNAVAILABLE", 503);

    const body: JourneySearchSuccess = {
      ok: true,
      fictional: true,
      source,
      connections,
    };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RequestFailure)
      return apiFailure(error.code, error.status, error.field);
    if (error instanceof JourneySearchError) {
      switch (error.code) {
        case "UNKNOWN_ORIGIN":
          return apiFailure("UNKNOWN_ORIGIN", 400, "fromStopId");
        case "UNKNOWN_DESTINATION":
          return apiFailure("UNKNOWN_DESTINATION", 400, "toStopId");
        case "INVALID_SERVICE_DATE":
          return apiFailure("INVALID_SERVICE_DATE", 422, "serviceDate");
        case "PROVIDER_DISABLED":
        case "REAL_PROVIDER_REJECTED":
        case "PROVIDER_UNAVAILABLE":
          return apiFailure("PROVIDER_UNAVAILABLE", 503);
        case "SEARCH_LIMIT_EXCEEDED":
          return apiFailure("SEARCH_LIMIT_EXCEEDED", 503);
      }
    }
    return apiFailure("INTERNAL_ERROR", 500);
  }
}
