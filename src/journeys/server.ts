import "server-only";

import { ProviderRegistry, TransportProviderError } from "../providers";
import { JourneySearchEngine, JourneySearchError } from "../search";
import { createRollingDemoCalendar } from "../transport/demo/materialize";
import type { StopCatalog } from "./contract";
import { apiFailure, handleJourneySearch } from "./http";

export function searchJourneys(request: Request) {
  return handleJourneySearch(request, {
    source() {
      try {
        return new ProviderRegistry().getProvider().getSourceInfo();
      } catch (error) {
        if (!(error instanceof TransportProviderError)) throw error;
        throw new JourneySearchError("PROVIDER_UNAVAILABLE", { cause: error });
      }
    },
    search(query) {
      return new JourneySearchEngine().search(query);
    },
  });
}

export async function listPlannerStops() {
  try {
    const calendar = createRollingDemoCalendar();
    const provider = new ProviderRegistry(calendar).getProvider();
    if (provider.getSourceInfo().kind !== "fictional")
      return apiFailure("PROVIDER_UNAVAILABLE", 503);

    const stops = (await provider.getStops())
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "cs-CZ"));
    const body: StopCatalog = {
      ok: true,
      fictional: true,
      stops,
      calendar: { startDate: calendar.startDate, endDate: calendar.endDate },
    };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiFailure("PROVIDER_UNAVAILABLE", 503);
  }
}
