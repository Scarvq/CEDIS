import { layers, namedFlavor } from "@protomaps/basemaps";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { PMTiles, Protocol } from "pmtiles";
import { basemapId } from "./basemap-config";
import type { MapTheme } from "./style";

const archivePath =
  process.env.NEXT_PUBLIC_CEDIS_BASEMAP_PATH ?? "/basemap/cedis.pmtiles";
const pidArchivePath =
  process.env.NEXT_PUBLIC_CEDIS_PID_BASEMAP_PATH ?? "/basemap/pid.pmtiles";
const language = "cs";
const glyphPath = "/basemap/fonts/{fontstack}/{range}.pbf";

const colors = {
  dark: {
    background: "#182123",
    earth: "#202725",
    water: "#254553",
    railway: "#576166",
    major: "#64615c",
    highway: "#7a7063",
    minor_a: "#4b504d",
    city_label: "#bcc4c1",
    city_label_halo: "#232b29",
    ocean_label: "#99bfce",
  },
  light: {
    background: "#e5e9e4",
    earth: "#f0eee7",
    water: "#a9cddd",
    railway: "#87918c",
    major: "#c5b7a3",
    highway: "#c8ac83",
    minor_a: "#d4cfc5",
    city_label: "#404d4b",
    city_label_halo: "#f0eee7",
    ocean_label: "#396275",
  },
} satisfies Record<MapTheme, Partial<ReturnType<typeof namedFlavor>>>;

const labels = new Set([
  "places_country",
  "places_region",
  "places_locality",
  "water_waterway_label",
  "water_label_lakes",
  "roads_labels_major",
]);

export function basemapLayers(theme: MapTheme): LayerSpecification[] {
  const flavor = { ...namedFlavor(theme), ...colors[theme] };
  return layers(basemapId, flavor, { lang: language }).flatMap(
    (layer): LayerSpecification[] => {
      const id = "basemap-" + layer.id;
      if (layer.type !== "symbol") return [{ ...layer, id }];
      if (!labels.has(layer.id)) return [];
      // The local extract uses Latin glyphs. Text-only labels need no sprites.
      const layout = { ...layer.layout, "text-font": ["Noto Sans Regular"] };
      delete layout["icon-image"];
      return [{ ...layer, id, layout }];
    },
  );
}

export function basemapUrl(origin: string, path = archivePath) {
  const url = new URL(path, origin);
  if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) {
    throw new Error(
      "The CEDIS basemap archive must be served from the app origin.",
    );
  }
  return "pmtiles://" + url.href;
}

export function withBasemap(
  schematic: StyleSpecification,
  theme: MapTheme,
  origin: string,
  pid = false,
): StyleSpecification {
  const overlay = schematic.layers.findIndex((layer) =>
    layer.id.startsWith("network-"),
  );
  return {
    ...schematic,
    glyphs: origin + glyphPath,
    sources: {
      ...schematic.sources,
      [basemapId]: {
        type: "vector",
        url: basemapUrl(origin, pid ? pidArchivePath : undefined),
      },
    },
    layers: [
      ...schematic.layers.slice(0, overlay),
      ...basemapLayers(theme),
      ...schematic.layers.slice(overlay),
    ],
  };
}

type RegisterProtocol = (scheme: string, handler: Protocol["tile"]) => void;

declare global {
  var cedisPmtilesRegistrations:
    WeakMap<RegisterProtocol, Protocol> | undefined;
}

export function registerBasemapProtocol(addProtocol: RegisterProtocol) {
  // Register per MapLibre instance, even when React remounts or Fast Refresh reloads this module.
  const registrations = (globalThis.cedisPmtilesRegistrations ??=
    new WeakMap());
  let protocol = registrations.get(addProtocol);
  if (!protocol) {
    protocol = new Protocol();
    addProtocol("pmtiles", protocol.tile);
    registrations.set(addProtocol, protocol);
  }
  return protocol;
}

export function resetBasemapArchive(
  protocol: Protocol,
  origin: string,
  pid = false,
) {
  // PMTiles can keep a rejected header promise for the archive's lifetime.
  protocol.add(
    new PMTiles(
      basemapUrl(origin, pid ? pidArchivePath : undefined).slice(
        "pmtiles://".length,
      ),
    ),
  );
}
