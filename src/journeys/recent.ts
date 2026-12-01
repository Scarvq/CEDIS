import {
  type JourneySearchRequest,
  maxPlannerTransfers,
  operatingEnd,
  operatingStart,
  plannerModes,
  validServiceDate,
  validStopId,
} from "./contract";

const key = "cedis-recent-searches-v1";
const limit = 4;

export interface RecentSearch {
  readonly query: JourneySearchRequest;
  readonly usedAt: number;
}

export function parseRecentSearches(raw: string | null): RecentSearch[] {
  try {
    const records: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(records)) return [];
    return records.filter(isRecentSearch).slice(0, limit);
  } catch {
    return [];
  }
}

function isRecentSearch(record: unknown): record is RecentSearch {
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
  const query = record.query as Partial<JourneySearchRequest>;
  const minute = query.departureFromMinutes ?? NaN;
  const transfers = query.maxTransfers ?? NaN;
  const modes = query.allowedModes;
  return (
    validStopId(query.fromStopId) &&
    validStopId(query.toStopId) &&
    query.fromStopId !== query.toStopId &&
    validServiceDate(query.serviceDate) &&
    Number.isInteger(minute) &&
    minute >= operatingStart &&
    minute <= operatingEnd &&
    Number.isInteger(transfers) &&
    transfers >= 0 &&
    transfers <= maxPlannerTransfers &&
    [5, 10, 20].some((size) => query.maxResults === size) &&
    Array.isArray(modes) &&
    modes.length > 0 &&
    new Set(modes).size === modes.length &&
    modes.every((mode) => plannerModes.includes(mode))
  );
}

export function readRecentSearches(): RecentSearch[] {
  try {
    return parseRecentSearches(localStorage.getItem(key));
  } catch {
    return [];
  }
}

export function addRecentSearch(
  records: readonly RecentSearch[],
  query: JourneySearchRequest,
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

export function writeRecentSearches(records: readonly RecentSearch[]) {
  try {
    localStorage.setItem(key, JSON.stringify(records));
  } catch {
    // Search and in-session history still work when device storage is unavailable.
  }
}
