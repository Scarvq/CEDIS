import type {
  PlannerConnection,
  PlannerLeg,
} from "../journeys/passenger-contract";
import type { StopId } from "../transport/model";
import {
  featureCollection,
  type MapPosition,
  type RouteFeature,
  type StopFeature,
} from "./contract";

export type StopRole = "origin" | "destination" | "transfer" | "intermediate";

interface JourneyCall {
  readonly stopId: StopId;
  readonly arrival?: number | null;
  readonly departure?: number | null;
}

export function legCalls(leg: PlannerLeg): readonly JourneyCall[] {
  return [leg.boarding, ...leg.intermediateStops, leg.alighting];
}

export function journeyRoles(
  connection?: PlannerConnection,
): ReadonlyMap<StopId, StopRole> {
  const roles = new Map<StopId, StopRole>();
  if (!connection) return roles;
  for (const leg of connection.legs) {
    for (const call of legCalls(leg)) roles.set(call.stopId, "intermediate");
  }
  for (const transfer of connection.transfers) {
    roles.set(transfer.stopId, "transfer");
    if ("boardingStopId" in transfer)
      roles.set(transfer.boardingStopId, "transfer");
  }
  roles.set(connection.fromStopId, "origin");
  roles.set(connection.toStopId, "destination");
  return roles;
}

export function journeyLines(
  stops: readonly StopFeature[],
  connection?: PlannerConnection,
) {
  if (!connection || !connection.fictional)
    return featureCollection<RouteFeature>([]);
  const positions = new Map(
    stops.map((point) => [point.id, point.geometry.coordinates]),
  );
  const features: RouteFeature[] = [];
  for (const leg of connection.legs) {
    const stopIds = legCalls(leg).map(({ stopId }) => stopId);
    const coordinates = stopIds.map((stopId) => positions.get(stopId));
    if (
      !coordinates.every((point): point is MapPosition => point !== undefined)
    )
      continue;
    features.push({
      type: "Feature",
      id: leg.tripId,
      geometry: { type: "LineString", coordinates },
      properties: {
        routeId: leg.routeId,
        mode: leg.mode,
        lineCode: leg.lineCode,
        stopIds,
        fictional: true,
        schematic: true,
        sourceId: connection.provenance.sourceId,
      },
    });
  }
  return featureCollection(features);
}
