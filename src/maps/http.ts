import { messages } from "../i18n";
import { plannerModes } from "../journeys/contract";
import type { ITransportDataProvider } from "../providers/types";
import type { StopId } from "../transport/model";
import {
  featureCollection,
  type MapNetwork,
  type MapPosition,
  type MapResponse,
  type RouteFeature,
  type StopFeature,
} from "./contract";

const headers = { "Cache-Control": "no-store" };

function validPosition(longitude: number, latitude: number) {
  return (
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180 &&
    Number.isFinite(latitude) &&
    Math.abs(latitude) <= 85.051129
  );
}

export async function projectNetwork(
  provider: ITransportDataProvider,
): Promise<MapNetwork> {
  const source = provider.getSourceInfo();
  if (
    !provider.isEnabled() ||
    !provider.isFictional() ||
    source.kind !== "fictional" ||
    !source.sourceId
  ) {
    throw new Error();
  }

  const [stops, routes] = await Promise.all([
    provider.getStops(),
    provider.getRoutes(),
  ]);
  const positions = new Map<StopId, MapPosition>();
  const stopFeatures: StopFeature[] = [];
  for (const stop of stops) {
    if (
      stop.provenance.kind !== "fictional" ||
      stop.provenance.sourceId !== source.sourceId ||
      !stop.name.trim() ||
      !stop.modes.length ||
      stop.modes.some((mode) => !plannerModes.includes(mode)) ||
      positions.has(stop.id) ||
      !validPosition(stop.longitude, stop.latitude)
    )
      continue;

    const coordinates: MapPosition = [stop.longitude, stop.latitude];
    positions.set(stop.id, coordinates);
    stopFeatures.push({
      type: "Feature",
      id: stop.id,
      geometry: { type: "Point", coordinates },
      properties: {
        name: stop.name,
        modes: stop.modes,
        fictional: true,
        sourceId: source.sourceId,
      },
    });
  }
  stopFeatures.sort((a, b) =>
    a.properties.name.localeCompare(b.properties.name, "cs-CZ"),
  );

  const routeFeatures: RouteFeature[] = [];
  for (const route of routes) {
    if (
      route.provenance.kind !== "fictional" ||
      route.provenance.sourceId !== source.sourceId ||
      !plannerModes.includes(route.service.mode) ||
      route.stopIds.length < 2
    )
      continue;

    const coordinates = route.stopIds.map((id) => positions.get(id));
    if (
      !coordinates.every((point): point is MapPosition => point !== undefined)
    )
      continue;
    routeFeatures.push({
      type: "Feature",
      id: route.id,
      geometry: { type: "LineString", coordinates },
      properties: {
        routeId: route.id,
        mode: route.service.mode,
        lineCode: route.lineCode,
        stopIds: route.stopIds,
        fictional: true,
        schematic: true,
        sourceId: source.sourceId,
      },
    });
  }
  return {
    ok: true,
    fictional: true,
    schematic: true,
    source,
    stops: featureCollection(stopFeatures),
    routes: featureCollection(routeFeatures),
    omittedStops: stops.length - stopFeatures.length,
    omittedRoutes: routes.length - routeFeatures.length,
  };
}

export async function handleMapRequest(
  request: Request,
  getProvider: () => ITransportDataProvider,
) {
  if (new URL(request.url).searchParams.size > 0) {
    const body: MapResponse = {
      ok: false,
      error: {
        code: "INVALID_MAP_REQUEST",
        message: messages.maps.invalidRequest,
      },
    };
    return Response.json(body, { status: 400, headers });
  }
  try {
    const body = await projectNetwork(getProvider());
    return Response.json(body, { headers });
  } catch {
    const body: MapResponse = {
      ok: false,
      error: {
        code: "MAP_DATA_UNAVAILABLE",
        message: messages.maps.dataUnavailable,
      },
    };
    return Response.json(body, { status: 503, headers });
  }
}
