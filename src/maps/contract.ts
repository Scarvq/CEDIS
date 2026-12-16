import type { PlannerMode } from "../journeys/networks";
import type { TransportSourceInfo } from "../providers/types";
import type { RouteId, StopId, TransportMode } from "../transport/model";

export type MapPosition = [longitude: number, latitude: number];

export type StopFeature = {
  type: "Feature";
  id: StopId;
  geometry: { type: "Point"; coordinates: MapPosition };
  properties: {
    name: string;
    modes: readonly TransportMode[];
    fictional: true;
    sourceId: string;
  };
};

export type RouteFeature = {
  type: "Feature";
  id: string;
  geometry: { type: "LineString"; coordinates: MapPosition[] };
  properties: {
    routeId: RouteId;
    mode: TransportMode;
    lineCode: string;
    stopIds: readonly StopId[];
    fictional: true;
    schematic: true;
    sourceId: string;
  };
};

export type FeatureCollection<Feature> = {
  type: "FeatureCollection";
  features: Feature[];
};

export interface MapNetwork {
  readonly ok: true;
  readonly fictional: true;
  readonly schematic: true;
  readonly source: TransportSourceInfo;
  readonly stops: FeatureCollection<StopFeature>;
  readonly routes: FeatureCollection<RouteFeature>;
  readonly omittedStops: number;
  readonly omittedRoutes: number;
}

export type PassengerStopFeature = Omit<StopFeature, "properties"> & {
  properties: Omit<StopFeature["properties"], "modes" | "fictional"> & {
    modes: readonly PlannerMode[];
    fictional: false;
  };
};
export type PassengerRouteFeature = Omit<RouteFeature, "properties"> & {
  properties: Omit<
    RouteFeature["properties"],
    "mode" | "fictional" | "schematic"
  > & { mode: PlannerMode; fictional: false; schematic: false };
};
export interface PassengerMapNetwork extends Omit<
  MapNetwork,
  "fictional" | "schematic" | "stops" | "routes"
> {
  readonly fictional: false;
  readonly schematic: false;
  readonly stops: FeatureCollection<PassengerStopFeature>;
  readonly routes: FeatureCollection<PassengerRouteFeature>;
  readonly bounds?: readonly [MapPosition, MapPosition];
}
export type DisplayMapNetwork = MapNetwork | PassengerMapNetwork;
export type DisplayRouteFeature = RouteFeature | PassengerRouteFeature;

export type MapResponse =
  | MapNetwork
  | {
      readonly ok: false;
      readonly error: {
        readonly code: "INVALID_MAP_REQUEST" | "MAP_DATA_UNAVAILABLE";
        readonly message: string;
      };
    };

export function featureCollection<F>(features: F[]): FeatureCollection<F> {
  return { type: "FeatureCollection", features };
}
