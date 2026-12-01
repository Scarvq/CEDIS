import type { LayerSpecification } from "maplibre-gl";
import type { MapTheme } from "../style";

const atlas = {
  dark: {
    land: "#151c23",
    field: "#1c2625",
    forest: "#21342e",
    built: "#303437",
    industry: "#37363c",
    park: "#294136",
    water: "#2b5265",
    primary: "#858787",
    secondary: "#666e70",
    street: "#586164",
    rail: "#737381",
    casing: "#1b2127",
  },
  light: {
    land: "#eeede6",
    field: "#e2e7d5",
    forest: "#ccdccc",
    built: "#dedad3",
    industry: "#d7d2d7",
    park: "#c3dec9",
    water: "#8bb6cc",
    primary: "#faf8f3",
    secondary: "#f7f5f0",
    street: "#f7f4ef",
    rail: "#8d8c92",
    casing: "#b5b3af",
  },
};

export function cartographyStyle(theme: MapTheme): LayerSpecification[] {
  const colors = atlas[theme];
  const fills = [
    ["field", colors.field, 7.5],
    ["forest", colors.forest, 7.5],
    ["built", colors.built, 8],
    ["industry", colors.industry, 9.5],
    ["park", colors.park, 10],
    ["pond", colors.water, 8.5],
  ] as const;
  const layers: LayerSpecification[] = [
    {
      id: "atlas-land",
      type: "background",
      paint: { "background-color": colors.land },
    },
  ];
  for (const [kind, color, minzoom] of fills) {
    layers.push({
      id: "atlas-" + kind,
      type: "fill",
      source: "fictional-region",
      filter: ["==", ["get", "kind"], kind],
      minzoom,
      paint: { "fill-color": color },
    });
  }

  const corridors = [
    { kind: "stream", color: colors.water, minzoom: 9.5, width: 1.1 },
    { kind: "river", color: colors.water, minzoom: 7.5, width: 2.1 },
    { kind: "street", color: colors.street, minzoom: 11, width: 1.2 },
    { kind: "secondary", color: colors.secondary, minzoom: 9.3, width: 1.7 },
    { kind: "primary", color: colors.primary, minzoom: 8, width: 2.5 },
    { kind: "rail", color: colors.rail, minzoom: 10, width: 1.1 },
  ] as const;
  for (const { kind, color, minzoom, width } of corridors) {
    const road = kind === "primary" || kind === "secondary";
    const zoomWidth = (
      extra: number,
    ): ["interpolate", ["linear"], ["zoom"], ...number[]] => [
      "interpolate",
      ["linear"],
      ["zoom"],
      8,
      width * 0.55 + extra,
      11,
      width + extra,
      15,
      width * 2.1 + extra,
    ];
    if (road) {
      layers.push({
        id: "atlas-" + kind + "-edge",
        type: "line",
        source: "fictional-region",
        minzoom,
        filter: ["==", ["get", "kind"], kind],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": colors.casing, "line-width": zoomWidth(1.1) },
      });
    }
    layers.push({
      id: "atlas-" + kind,
      type: "line",
      source: "fictional-region",
      minzoom,
      filter: ["==", ["get", "kind"], kind],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": color,
        "line-width": zoomWidth(0),
        ...(kind === "rail" && { "line-dasharray": [2, 1.5] }),
      },
    });
  }
  return layers;
}
