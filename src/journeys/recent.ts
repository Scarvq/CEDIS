import type { PlannerQuery } from "./passenger-contract";
import type { PlannerNetwork } from "./networks";
import { parsePidQuery, parseQuery } from "./validate";

const key = "cedis-recent-searches-v1";
const limit = 4;

export interface RecentSearch {
  readonly query: PlannerQuery;
  readonly usedAt: number;
}

export function parseRecentSearches(
  raw: string | null,
  network: PlannerNetwork = "demo",
): RecentSearch[] {
  try {
    const records: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(records)) return [];
    return records
      .filter((record): record is RecentSearch =>
        isRecentSearch(record, network),
      )
      .slice(0, limit);
  } catch {
    return [];
  }
}

function isRecentSearch(
  record: unknown,
  network: PlannerNetwork,
): record is RecentSearch {
  if (
    !record ||
    typeof record !== "object" ||
    !("usedAt" in record) ||
    typeof record.usedAt !== "number" ||
    !Number.isFinite(record.usedAt) ||
    record.usedAt <= 0 ||
    record.usedAt > 8.64e15 ||
    !("query" in record) ||
    !record.query ||
    typeof record.query !== "object"
  )
    return false;
  try {
    const query =
      network === "pid"
        ? parsePidQuery(record.query)
        : parseQuery(record.query);
    return (
      query.maxTransfers !== undefined &&
      !!query.allowedModes &&
      (network === "pid" || [5, 10, 20].includes(query.maxResults ?? 0))
    );
  } catch {
    return false;
  }
}

export function readRecentSearches(
  network: PlannerNetwork = "demo",
): RecentSearch[] {
  try {
    return parseRecentSearches(
      localStorage.getItem(network === "pid" ? key + "-pid" : key),
      network,
    );
  } catch {
    return [];
  }
}

export function addRecentSearch(
  records: readonly RecentSearch[],
  query: PlannerQuery,
  usedAt = Date.now(),
): RecentSearch[] {
  return [
    { query, usedAt },
    ...records.filter(
      ({ query: previous }) =>
        previous.fromStopId !== query.fromStopId ||
        previous.toStopId !== query.toStopId,
    ),
  ].slice(0, limit);
}

export function writeRecentSearches(
  records: readonly RecentSearch[],
  network: PlannerNetwork = "demo",
) {
  try {
    localStorage.setItem(
      network === "pid" ? key + "-pid" : key,
      JSON.stringify(records),
    );
  } catch {
    // Search and in-session history still work when device storage is unavailable.
  }
}
