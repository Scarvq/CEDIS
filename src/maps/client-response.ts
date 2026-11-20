import { isRecord } from "../http/json";
import { plannerModes, validStopId } from "../journeys/contract";
import type { MapNetwork } from "./contract";

function coordinate(value: unknown, limit: number) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value) <= limit
  );
}

function position(value: unknown) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    coordinate(value[0], 180) &&
    coordinate(value[1], 85.051129)
  );
}

function mode(value: unknown) {
  return plannerModes.some((item) => item === value);
}

function point(value: unknown, sourceId: string) {
  return (
    isRecord(value) &&
    value.type === "Feature" &&
    validStopId(value.id) &&
    isRecord(value.geometry) &&
    value.geometry.type === "Point" &&
    position(value.geometry.coordinates) &&
    isRecord(value.properties) &&
    value.properties.fictional === true &&
    value.properties.sourceId === sourceId &&
    typeof value.properties.name === "string" &&
    !!value.properties.name.trim() &&
    Array.isArray(value.properties.modes) &&
    value.properties.modes.length > 0 &&
    value.properties.modes.every(mode)
  );
}

function line(value: unknown, sourceId: string) {
  return (
    isRecord(value) &&
    value.type === "Feature" &&
    typeof value.id === "string" &&
    isRecord(value.geometry) &&
    value.geometry.type === "LineString" &&
    Array.isArray(value.geometry.coordinates) &&
    value.geometry.coordinates.length >= 2 &&
    value.geometry.coordinates.every(position) &&
    isRecord(value.properties) &&
    value.properties.fictional === true &&
    value.properties.schematic === true &&
    value.properties.sourceId === sourceId &&
    mode(value.properties.mode) &&
    typeof value.properties.lineCode === "string" &&
    typeof value.properties.routeId === "string" &&
    Array.isArray(value.properties.stopIds) &&
    value.properties.stopIds.every(validStopId) &&
    value.properties.stopIds.length === value.geometry.coordinates.length
  );
}

function count(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isMapNetwork(value: unknown): value is MapNetwork {
  if (
    !isRecord(value) ||
    value.ok !== true ||
    value.fictional !== true ||
    value.schematic !== true ||
    !isRecord(value.source) ||
    value.source.kind !== "fictional" ||
    typeof value.source.sourceId !== "string"
  )
    return false;

  const { sourceId } = value.source;
  return (
    isRecord(value.stops) &&
    value.stops.type === "FeatureCollection" &&
    Array.isArray(value.stops.features) &&
    value.stops.features.every((item) => point(item, sourceId)) &&
    isRecord(value.routes) &&
    value.routes.type === "FeatureCollection" &&
    Array.isArray(value.routes.features) &&
    value.routes.features.every((item) => line(item, sourceId)) &&
    count(value.omittedStops) &&
    count(value.omittedRoutes)
  );
}
