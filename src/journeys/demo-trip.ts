import { ProviderRegistry } from "../providers/registry";
import { projectNetwork } from "../maps/http";
import { featureCollection, type MapPosition } from "../maps/contract";
import { parseDepartureTime } from "./time";
import {
  departureReference,
  type BoardClock,
  type TripResolver,
} from "./scheduled-trip";

export async function demoBoard(
  stop: string | undefined,
  { date, time }: BoardClock,
) {
  const provider = new ProviderRegistry().getProvider();
  const [stops, routes] = await Promise.all([
    provider.getStops(),
    provider.getRoutes(),
  ]);
  const selected = stops.find((s) => s.id === stop) ?? stops[0];
  const trips = await provider.getTrips(date).catch(() => undefined);
  const from = parseDepartureTime(time);
  const rows = (trips ?? [])
    .flatMap((trip) => {
      const route = routes.find((item) => item.id === trip.routeId);
      const destination = stops.find(
        (item) => item.id === trip.stopTimes.at(-1)?.stopId,
      )?.name;
      if (!route || !destination) return [];
      return trip.stopTimes.flatMap((call, index) => {
        if (
          call.stopId !== selected.id ||
          call.departure === null ||
          call.departure < from ||
          index === trip.stopTimes.length - 1
        )
          return [];
        return [
          {
            id: departureReference(
              "demo",
              String(provider.getSourceInfo().sourceVersion),
              trip.id,
              date,
              call.sequence,
              call.stopId,
            ),
            time: call.departure,
            line: route.lineCode,
            mode: route.service.mode,
            destination,
            trip,
            index,
          },
        ];
      });
    })
    .sort((a, b) => a.time - b.time || a.line.localeCompare(b.line, "cs"))
    .slice(0, 30);
  return { stops, selected, rows, provider, unavailable: !trips };
}

export const resolveDemoTrip: TripResolver = async (context, reference) => {
  if (
    context.network !== "demo" ||
    !Number.isFinite(parseDepartureTime(context.time))
  )
    return;
  const { stops, selected, rows, provider } = await demoBoard(
    context.stop,
    context,
  );
  const row = rows.find((item) => item.id === reference);
  if (!row || selected.id !== context.stop) return;
  const remaining = row.trip.stopTimes.slice(row.index);
  const stopIds = remaining.map((call) => call.stopId);
  const calls = remaining.map(({ stopId, arrival, departure }) => ({
    name: stops.find((s) => s.id === stopId)!.name,
    arrival,
    departure,
  }));
  const detail = {
    line: row.line,
    mode: row.mode,
    destination: row.destination,
    calls,
  };
  const source = await projectNetwork(provider).catch(() => undefined);
  if (!source) return detail;
  const features = source.stops.features.filter((stop) =>
    stopIds.includes(stop.id),
  );
  const coordinates = stopIds.map(
    (id) => features.find((s) => s.id === id)?.geometry.coordinates,
  );
  if (!coordinates.every((point): point is MapPosition => !!point))
    return detail;
  return {
    ...detail,
    map: {
      stopIds,
      network: {
        ...source,
        stops: featureCollection(features),
        routes: featureCollection([
          {
            type: "Feature",
            id: reference,
            geometry: { type: "LineString", coordinates },
            properties: {
              fictional: true,
              schematic: true,
              mode: row.mode,
              lineCode: row.line,
              routeId: row.trip.routeId,
              stopIds,
              sourceId: row.trip.provenance.sourceId,
            },
          },
        ]),
      },
    },
  };
};
