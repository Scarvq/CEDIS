import "server-only";

import { isSearchSuccess, isStopCatalog } from "./client-response";
import { readJourneyRoute } from "./route-state";
import { listPlannerStops, searchJourneys } from "./server";
import { resolvePidJourney } from "./pid-server";

export type JourneyPageParams = Record<string, string | string[] | undefined>;

export async function resolveJourney(params: JourneyPageParams) {
  const values = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value !== "string") return { status: "invalid" } as const;
    values.set(key, value);
  }

  const route = readJourneyRoute(values);
  if (!route?.id) return { status: "invalid" } as const;
  if ("network" in route.query) return resolvePidJourney(route.query, route.id);

  // Invoke the existing guarded handlers directly on the server, with no network request.
  const [results, catalog] = await Promise.all([
    searchJourneys(
      new Request("http://localhost/api/journeys/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(route.query),
      }),
    ),
    listPlannerStops(new Request("http://localhost/api/journeys/stops")),
  ]);
  if (results.status >= 500 || !catalog.ok)
    return { status: "unavailable", query: route.query } as const;
  if (!results.ok) return { status: "expired", query: route.query } as const;

  const [payload, stopData]: unknown[] = await Promise.all([
    results.json(),
    catalog.json(),
  ]);
  if (!isSearchSuccess(payload) || !isStopCatalog(stopData))
    return { status: "unavailable", query: route.query } as const;

  const connection = payload.connections.find(({ id }) => id === route.id);
  if (!connection) return { status: "expired", query: route.query } as const;
  return {
    status: "ready",
    connection,
    stops: stopData.stops,
    query: route.query,
  } as const;
}
