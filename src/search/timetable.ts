import { TransportProviderError } from "../providers/errors";
import type {
  ITransportDataProvider,
  TripWithStopTimes,
} from "../providers/types";
import type { Route, StopId, TransportMode } from "../transport/model";
import { compareIds } from "./dominance";
import { JourneySearchError } from "./errors";
import { indexTransferRules } from "./transfer-rules";
import type { SearchQuery } from "./types";

const serviceStart = 5 * 60;
const serviceEnd = 22 * 60;

export interface Boarding {
  readonly trip: TripWithStopTimes;
  readonly route: Route;
  readonly index: number;
  readonly departure: number;
}

async function readProvider(
  provider: ITransportDataProvider,
  query: SearchQuery,
) {
  try {
    if (!provider.isEnabled())
      throw new JourneySearchError("PROVIDER_DISABLED");
    if (!provider.isFictional())
      throw new JourneySearchError("REAL_PROVIDER_REJECTED");
    const source = provider.getSourceInfo();
    if (source.kind !== "fictional")
      throw new JourneySearchError("REAL_PROVIDER_REJECTED");
    const stops = await provider.getStops();
    const stopIds = new Set(stops.map((stop) => stop.id));
    if (stopIds.size !== stops.length)
      throw new JourneySearchError("INVALID_PROVIDER_DATA");
    if (!stopIds.has(query.fromStopId))
      throw new JourneySearchError("UNKNOWN_ORIGIN");
    if (!stopIds.has(query.toStopId))
      throw new JourneySearchError("UNKNOWN_DESTINATION");

    const [routes, trips, rules] = await Promise.all([
      provider.getRoutes(),
      provider.getTrips(query.serviceDate),
      provider.getTransferRules(),
    ]);
    if (
      !source.sourceId ||
      [stops, routes, trips, rules].some((records) =>
        records.some(
          ({ provenance }) =>
            provenance.kind !== "fictional" ||
            provenance.sourceId !== source.sourceId,
        ),
      )
    ) {
      throw new JourneySearchError("INVALID_PROVIDER_DATA");
    }
    return { source, stopIds, routes, trips, rules };
  } catch (cause) {
    if (cause instanceof JourneySearchError) throw cause;
    if (cause instanceof TransportProviderError) {
      switch (cause.code) {
        case "INVALID_SERVICE_DATE":
        case "PROVIDER_DISABLED":
        case "REAL_PROVIDER_REJECTED":
          throw new JourneySearchError(cause.code, { cause });
      }
    }
    throw new JourneySearchError("PROVIDER_UNAVAILABLE", { cause });
  }
}

function validateCalls(
  trip: TripWithStopTimes,
  route: Route,
  stopIds: ReadonlySet<StopId>,
): void {
  if (trip.stopTimes.length !== route.stopIds.length) {
    throw new JourneySearchError("INVALID_PROVIDER_DATA");
  }

  let lastEvent = -1;
  for (const [index, call] of trip.stopTimes.entries()) {
    const firstEvent = call.arrival ?? call.departure;
    const finalEvent = call.departure ?? call.arrival;
    if (
      call.tripId !== trip.id ||
      call.sequence !== index ||
      call.stopId !== route.stopIds[index] ||
      !stopIds.has(call.stopId) ||
      call.provenance.kind !== "fictional" ||
      call.provenance.sourceId !== trip.provenance.sourceId ||
      (firstEvent !== null &&
        (!Number.isInteger(firstEvent) || firstEvent <= lastEvent)) ||
      (finalEvent !== null &&
        (!Number.isInteger(finalEvent) || finalEvent >= 24 * 60)) ||
      (call.arrival !== null &&
        call.departure !== null &&
        call.arrival > call.departure)
    ) {
      throw new JourneySearchError("INVALID_PROVIDER_DATA");
    }
    if (finalEvent !== null) lastEvent = finalEvent;
  }
}

function indexBoardings(
  trips: readonly TripWithStopTimes[],
  routes: readonly Route[],
  stopIds: ReadonlySet<StopId>,
  serviceDate: string,
  allowedModes: ReadonlySet<TransportMode>,
) {
  const byRoute = new Map(routes.map((route) => [route.id, route]));
  if (byRoute.size !== routes.length)
    throw new JourneySearchError("INVALID_PROVIDER_DATA");
  const tripIds = new Set<string>();
  const byStop = new Map<StopId, Boarding[]>();

  for (const trip of trips) {
    if (trip.serviceDate !== serviceDate) continue;
    const route = byRoute.get(trip.routeId);
    if (!route || tripIds.has(trip.id))
      throw new JourneySearchError("INVALID_PROVIDER_DATA");
    tripIds.add(trip.id);
    if (!allowedModes.has(route.service.mode)) continue;

    validateCalls(trip, route, stopIds);
    const originDeparture = trip.stopTimes[0]?.departure;
    const terminal = trip.stopTimes.at(-1);
    if (
      originDeparture == null ||
      terminal?.arrival == null ||
      terminal.departure !== null
    ) {
      throw new JourneySearchError("INVALID_PROVIDER_DATA");
    }
    if (originDeparture < serviceStart || terminal.arrival > serviceEnd)
      continue;

    trip.stopTimes.forEach((call, index) => {
      if (call.departure === null) return;
      const boarding = { trip, route, index, departure: call.departure };
      const boardings = byStop.get(call.stopId);
      if (boardings) boardings.push(boarding);
      else byStop.set(call.stopId, [boarding]);
    });
  }

  for (const boardings of byStop.values()) {
    boardings.sort(
      (a, b) =>
        a.departure - b.departure ||
        compareIds(a.trip.id, b.trip.id) ||
        a.index - b.index,
    );
  }
  return byStop;
}

export async function loadTimetable(
  provider: ITransportDataProvider,
  query: SearchQuery,
  allowedModes: ReadonlySet<TransportMode>,
) {
  const { source, stopIds, routes, trips, rules } = await readProvider(
    provider,
    query,
  );
  return {
    source,
    stopCount: stopIds.size,
    boardings: indexBoardings(
      trips,
      routes,
      stopIds,
      query.serviceDate,
      allowedModes,
    ),
    minimumTransfer: indexTransferRules(rules),
  };
}
