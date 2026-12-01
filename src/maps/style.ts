import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { plannerModes } from "../journeys/contract";
import type { MapNetwork } from "./contract";
import { demoBasemap } from "./demo-region/basemap";
import { cartographyStyle } from "./demo-region/style";

export const mapPalettes = {
  dark: {
    // WebGL paint values cannot resolve CSS variables. Match the dark inset token.
    surface: "#141a22",
    rail: "#8fa2ff",
    bus: "#ffb850",
    tram: "#ff85a2",
  },
  light: {
    surface: "#eaf1fa",
    rail: "#384bb5",
    bus: "#865300",
    tram: "#9a324e",
  },
} as const;

export type MapTheme = keyof typeof mapPalettes;

const dashPatterns = { bus: [3, 2], tram: [1, 1.25] };

export function schematicStyle(
  network: MapNetwork,
  theme: MapTheme,
): StyleSpecification {
  const palette = mapPalettes[theme];
  const context: LayerSpecification[] = plannerModes.map((mode) => ({
    id: "network-" + mode,
    type: "line",
    source: "network",
    filter: ["==", ["get", "mode"], mode],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": palette[mode],
      "line-opacity": 0.68,
      "line-width": mode === "rail" ? 2.5 : 2,
      ...(mode !== "rail" && { "line-dasharray": dashPatterns[mode] }),
    },
  }));
  const journey: LayerSpecification[] = plannerModes.map((mode) => ({
    id: "journey-" + mode,
    type: "line",
    source: "journey",
    filter: ["==", ["get", "mode"], mode],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": palette[mode],
      "line-width": 5,
      ...(mode !== "rail" && { "line-dasharray": dashPatterns[mode] }),
    },
  }));
  return {
    version: 8,
    sources: {
      "fictional-region": { type: "geojson", data: demoBasemap },
      network: { type: "geojson", data: network.routes },
      journey: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
    },
    layers: [
      {
        id: "paper",
        type: "background",
        paint: { "background-color": palette.surface },
      },
      ...cartographyStyle(theme),
      ...context,
      {
        id: "journey-outline",
        type: "line",
        source: "journey",
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": palette.surface, "line-width": 9 },
      },
      ...journey,
    ],
  };
}
