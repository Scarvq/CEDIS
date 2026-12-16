import type { PlannerQuery } from "./passenger-contract";
import { parsePidQuery, parseQuery } from "./validate";

export const detailPath = "/spojeni/detail";
export const journeyMapPath = detailPath + "/mapa";

export function journeyHref(path: string, query: PlannerQuery, id?: string) {
  const values = new URLSearchParams({
    from: query.fromStopId,
    to: query.toStopId,
    date: query.serviceDate,
    at: String(query.departureFromMinutes),
  });
  if ("network" in query) values.set("network", query.network);
  if (query.allowedModes) values.set("modes", query.allowedModes.join(","));
  if (query.maxTransfers !== undefined)
    values.set("changes", String(query.maxTransfers));
  if (query.maxResults !== undefined)
    values.set("limit", String(query.maxResults));
  if (id) values.set("journey", id);
  return path + "?" + values.toString();
}

function integerParam(params: URLSearchParams, name: string) {
  const value = params.get(name);
  if (value === null) return undefined;
  return /^\d{1,4}$/.test(value) ? Number(value) : NaN;
}

export function readJourneyRoute(params: URLSearchParams) {
  const names = new Set([
    "from",
    "to",
    "date",
    "at",
    "modes",
    "changes",
    "limit",
    "journey",
    "network",
  ]);
  for (const [key, value] of params) {
    if (!names.delete(key) || value.length > (key === "journey" ? 1400 : 64))
      return undefined;
  }

  const id = params.get("journey") ?? undefined;
  if (id !== undefined && !id.startsWith("journey:")) return undefined;

  try {
    const body = {
      fromStopId: params.get("from"),
      toStopId: params.get("to"),
      serviceDate: params.get("date"),
      departureFromMinutes: integerParam(params, "at"),
      allowedModes: params.get("modes")?.split(","),
      maxTransfers: integerParam(params, "changes"),
      maxResults: integerParam(params, "limit"),
    };
    const network = params.get("network");
    const query =
      network === "pid"
        ? parsePidQuery({ ...body, network })
        : network === null
          ? parseQuery(body)
          : undefined;
    if (!query || (id && (network === "pid") !== id.startsWith("journey:pid-")))
      return;
    return { query, id };
  } catch {
    return undefined;
  }
}
