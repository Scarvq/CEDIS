import { messages } from "../i18n";
import type { TransportSourceInfo } from "../providers/types";
import { JourneySearchError } from "../search/errors";
import type { JourneyConnection } from "../search/types";

import {
  type ApiErrorCode,
  type ApiFailure,
  type JourneySearchRequest,
  type JourneySearchSuccess,
  type SearchField,
} from "./contract";
import { parseQuery, RequestFailure } from "./validate";

const maxBodyBytes = 4096;
interface SearchDependencies {
  readonly source: () => TransportSourceInfo;
  readonly search: (
    query: JourneySearchRequest,
  ) => Promise<readonly JourneyConnection[]>;
}

export function apiFailure(
  code: ApiErrorCode,
  status: number,
  field?: SearchField,
  allow?: string,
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
    headers: { "Cache-Control": "no-store", ...(allow && { Allow: allow }) },
  });
}

export async function readBody(request: Request): Promise<unknown> {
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

export async function handleJourneySearch(
  request: Request,
  dependencies: SearchDependencies,
) {
  try {
    if (new URL(request.url).searchParams.size > 0)
      return apiFailure("INVALID_REQUEST", 400);
    const query = parseQuery(await readBody(request));
    const source = dependencies.source();
    if (source.kind !== "fictional" || !source.sourceId)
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
