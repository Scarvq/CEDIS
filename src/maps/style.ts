import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { demoModes, pidModes } from "../journeys/networks";
import type { DisplayMapNetwork } from "./contract";
import { demoBasemap } from "./demo-region/basemap";
import { cartographyStyle } from "./demo-region/style";

export const mapPalettes = {
  dark: {
    // WebGL paint values cannot resolve CSS variables. Match the dark inset token.
    surface: "#141a22",
    rail: "#8fa2ff",
    bus: "#ffb850",
    tram: "#ff85a2",
    metro: "#59c8ed",
    trolleybus: "#8ad7b0",
    ferry: "#78d4de",
    funicular: "#c89efa",
  },
  light: {
    surface: "#eaf1fa",
    rail: "#384bb5",
    bus: "#865300",
    tram: "#9a324e",
    metro: "#075a7a",
    trolleybus: "#176749",
    ferry: "#086476",
    funicular: "#6d3792",
  },
} as const;

export type MapTheme = keyof typeof mapPalettes;

const dashPatterns = { bus: [3, 2], tram: [1, 1.25] };
export const mapModes = (fictional: boolean) =>
  fictional ? demoModes : pidModes;

export function schematicStyle(
  network: DisplayMapNetwork,
  theme: MapTheme,
): StyleSpecification {
  const palette = mapPalettes[theme];
  const context: LayerSpecification[] = mapModes(network.fictional).map(
    (mode) => ({
      id: "network-" + mode,
      type: "line",
      source: "network",
      filter: ["==", ["get", "mode"], mode],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": palette[mode],
        "line-opacity": 0.68,
        "line-width": mode === "rail" ? 2.5 : 2,
        ...((mode === "bus" || mode === "tram") && {
          "line-dasharray": dashPatterns[mode],
        }),
      },
    }),
  );
  const journey: LayerSpecification[] = mapModes(network.fictional).map(
    (mode) => ({
      id: "journey-" + mode,
      type: "line",
      source: "journey",
      filter: ["==", ["get", "mode"], mode],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": palette[mode],
        "line-width": 5,
        ...((mode === "bus" || mode === "tram") && {
          "line-dasharray": dashPatterns[mode],
        }),
      },
    }),
  );
  return {
    version: 8,
    sources: {
      ...(network.fictional && {
        "fictional-region": { type: "geojson" as const, data: demoBasemap },
      }),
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
      ...(network.fictional ? cartographyStyle(theme) : []),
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
