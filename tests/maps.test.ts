import {
  basemapLayers,
  basemapUrl,
  registerBasemapProtocol,
  withBasemap,
} from "../src/maps/basemap";
// @vitest-environment node

import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { messages } from "../src/i18n";
import { handleMapRequest, projectNetwork } from "../src/maps/http";
import { availableMapTargets } from "../src/maps/targets";
import { journeyLines, journeyRoles } from "../src/maps/journey";
import { demoBasemap, settlements } from "../src/maps/demo-region/basemap";
import { mapPalettes, schematicStyle } from "../src/maps/style";
import { CedisDemoProvider } from "../src/providers/demo/CedisDemoProvider";
import { JourneySearchEngine } from "../src/search";
import { createDemoCalendar } from "../src/transport/demo/materialize";

const provider = new CedisDemoProvider();
const calendar = createDemoCalendar({
  startDate: "2026-11-20",
  endDate: "2026-11-20",
});
const engine = new JourneySearchEngine({ calendar });
const query = {
  fromStopId: "stop:HRA",
  toStopId: "stop:SID",
  serviceDate: "2026-11-20",
  departureFromMinutes: 480,
  maxTransfers: 2,
  allowedModes: ["rail", "tram"],
} as const;

describe("provider map projection", () => {
  it("preserves the 16 canonical points in GeoJSON longitude, latitude order", async () => {
    const network = await projectNetwork(provider);
    expect(network.stops.type).toBe("FeatureCollection");
    expect(network.stops.features).toHaveLength(16);
    expect(
      Object.fromEntries(
        network.stops.features.map(({ id, geometry }) => [
          id,
          geometry.coordinates,
        ]),
      ),
    ).toEqual({
      "stop:HRA": [15.08, 49.562],
      "stop:HRZ": [15.14, 49.556],
      "stop:NBN": [15.2, 49.55],
      "stop:VLL": [15.27, 49.542],
      "stop:VEL": [15.34, 49.535],
      "stop:JAV": [15.23, 49.68],
      "stop:JAL": [15.215, 49.62],
      "stop:LHM": [15.175, 49.49],
      "stop:LHO": [15.16, 49.43],
      "stop:UDM": [15.12, 49.51],
      "stop:STU": [15.05, 49.47],
      "stop:VEH": [15.342, 49.536],
      "stop:NAM": [15.195, 49.554],
      "stop:NEM": [15.188, 49.559],
      "stop:SID": [15.185, 49.565],
      "stop:PRU": [15.212, 49.542],
    });
    for (const feature of network.stops.features) {
      expect(feature).toMatchObject({
        type: "Feature",
        geometry: { type: "Point" },
        properties: { fictional: true, sourceId: "source:cedis-demo" },
      });
    }
    expect(network).toMatchObject({
      fictional: true,
      schematic: true,
      source: {
        providerId: "cedis-demo",
        kind: "fictional",
        sourceId: "source:cedis-demo",
      },
      omittedStops: 0,
      omittedRoutes: 0,
    });
  });

  it("projects schematic route lines in canonical stop order", async () => {
    const network = await projectNetwork(provider);
    const sourceRoutes = await provider.getRoutes();
    const points = new Map(
      network.stops.features.map((point) => [
        point.id,
        point.geometry.coordinates,
      ]),
    );
    expect(network.routes.type).toBe("FeatureCollection");
    expect(network.routes.features).toHaveLength(sourceRoutes.length);
    for (const [index, source] of sourceRoutes.entries()) {
      expect(network.routes.features[index]).toMatchObject({
        type: "Feature",
        id: source.id,
        properties: {
          mode: source.service.mode,
          lineCode: source.lineCode,
          stopIds: source.stopIds,
          schematic: true,
          fictional: true,
          sourceId: source.provenance.sourceId,
        },
        geometry: {
          type: "LineString",
          coordinates: source.stopIds.map((id) => points.get(id)),
        },
      });
    }
  });

  it("omits invalid coordinates and whole affected lines without joining across a missing stop", async () => {
    const mock = new CedisDemoProvider();
    const stops = await mock.getStops();
    vi.spyOn(mock, "getStops").mockResolvedValue(
      stops.map((stop) =>
        stop.id === "stop:NBN" ? { ...stop, longitude: Infinity } : stop,
      ),
    );
    const network = await projectNetwork(mock);
    expect(network.omittedStops).toBe(1);
    expect(network.omittedRoutes).toBeGreaterThan(0);
    expect(
      network.routes.features.every(
        (feature) => !feature.properties.stopIds.includes("stop:NBN"),
      ),
    ).toBe(true);
  });

  it("returns fictional GeoJSON with its cache policy", async () => {
    const response = await handleMapRequest(
      new Request("http://localhost/api/maps/network"),
      () => provider,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual(await projectNetwork(provider));
  });

  it.each(["providerId=pid", "bounds=", "serviceDate=2026-11-20"])(
    "rejects query parameters before constructing a provider (%s)",
    async (query) => {
      const factory = vi.fn(() => provider);
      const response = await handleMapRequest(
        new Request("http://localhost/api/maps/network?" + query),
        factory,
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        ok: false,
        error: {
          code: "INVALID_MAP_REQUEST",
          message: messages.maps.invalidRequest,
        },
      });
      expect(factory).not.toHaveBeenCalled();
    },
  );

  it("rejects a real source, disabled provider and private exception with a safe 503", async () => {
    const real = new CedisDemoProvider();
    vi.spyOn(real, "isFictional").mockReturnValue(false);
    const disabled = new CedisDemoProvider();
    vi.spyOn(disabled, "isEnabled").mockReturnValue(false);
    const failing = new CedisDemoProvider();
    vi.spyOn(failing, "getStops").mockRejectedValue(
      new Error("private diagnostic"),
    );
    for (const mock of [real, disabled, failing]) {
      const response = await handleMapRequest(
        new Request("http://localhost/api/maps/network"),
        () => mock,
      );
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({
        ok: false,
        error: {
          code: "MAP_DATA_UNAVAILABLE",
          message: messages.maps.dataUnavailable,
        },
      });
    }
  });
});

describe("scheduled journey map", () => {
  it("draws only the real timed calls in the same leg order and marks the canonical transfer", async () => {
    const [result] = await engine.search(query);
    const network = await projectNetwork(provider);
    const lines = journeyLines(network.stops.features, result);
    expect(lines.features.map((line) => line.properties.stopIds)).toEqual([
      ["stop:HRA", "stop:HRZ", "stop:NBN"],
      ["stop:NBN", "stop:NAM", "stop:NEM", "stop:SID"],
    ]);
    expect(lines.features.map((line) => line.id)).toEqual(
      result.legs.map((leg) => leg.tripId),
    );
    expect(lines.features[0].geometry.coordinates).toEqual([
      [15.08, 49.562],
      [15.14, 49.556],
      [15.2, 49.55],
    ]);
    expect([...journeyRoles(result)]).toEqual([
      ["stop:HRA", "origin"],
      ["stop:HRZ", "intermediate"],
      ["stop:NBN", "transfer"],
      ["stop:NAM", "intermediate"],
      ["stop:NEM", "intermediate"],
      ["stop:SID", "destination"],
    ]);
    expect(
      lines.features.every(
        ({ properties }) => properties.schematic && properties.fictional,
      ),
    ).toBe(true);
  });

  it("keeps stop roles when a leg cannot be mapped, and shows only network lines without a journey", async () => {
    const [result] = await engine.search(query);
    const network = await projectNetwork(provider);
    const incomplete = network.stops.features.filter(
      ({ id }) => id !== "stop:HRZ",
    );
    expect(
      journeyLines(incomplete, result).features.map(
        ({ properties }) => properties.mode,
      ),
    ).toEqual(["tram"]);
    expect(journeyRoles(result).get("stop:HRZ")).toBe("intermediate");
    expect(journeyLines(incomplete).features).toEqual([]);
    expect(journeyRoles().size).toBe(0);
  });

  it("uses distinct theme colors with inline GeoJSON sources and no external style assets", async () => {
    const network = await projectNetwork(provider);
    for (const theme of ["dark", "light"] as const) {
      const style = schematicStyle(network, theme);
      expect(style).toMatchObject({
        version: 8,
        sources: {
          "fictional-region": { type: "geojson", data: demoBasemap },
          network: { type: "geojson", data: network.routes },
          journey: { type: "geojson" },
        },
      });
      expect(style.layers.find(({ id }) => id === "paper")).toMatchObject({
        paint: { "background-color": mapPalettes[theme].surface },
      });
      expect(
        style.layers.find(({ id }) => id === "journey-tram"),
      ).toMatchObject({
        paint: {
          "line-color": mapPalettes[theme].tram,
          "line-dasharray": expect.any(Array),
        },
      });
      expect(JSON.stringify(style)).not.toMatch(/https?:/);
      expect(style.glyphs).toBeUndefined();
      expect(style.sprite).toBeUndefined();
    }
    expect(mapPalettes.dark.surface).not.toBe(mapPalettes.light.surface);
  });

  it("keeps fictional geography small, canonical labels known, and routes above the basemap", async () => {
    const network = await projectNetwork(provider);
    const style = schematicStyle(network, "dark");
    const ids = style.layers.map(({ id }) => id);
    expect(ids.indexOf("atlas-rail")).toBeLessThan(ids.indexOf("network-rail"));
    expect(ids.indexOf("network-tram")).toBeLessThan(
      ids.indexOf("journey-outline"),
    );
    expect(
      style.layers.find(({ id }) => id === "atlas-street")?.minzoom,
    ).toBeGreaterThan(
      style.layers.find(({ id }) => id === "atlas-primary")?.minzoom ??
        Infinity,
    );
    expect(
      new Set(demoBasemap.features.map(({ properties }) => properties.kind)),
    ).toEqual(
      new Set([
        "forest",
        "field",
        "built",
        "industry",
        "park",
        "pond",
        "river",
        "stream",
        "primary",
        "secondary",
        "street",
        "rail",
      ]),
    );
    for (const { geometry } of demoBasemap.features) {
      if (geometry.type === "Polygon") {
        expect(geometry.coordinates[0].length).toBeGreaterThan(3);
        expect(geometry.coordinates[0].at(-1)).toEqual(
          geometry.coordinates[0][0],
        );
      }
    }
    const names = network.stops.features.map(
      ({ properties }) => properties.name,
    );
    expect(
      settlements.every(({ name }) =>
        names.some((stop) => stop === name || stop.startsWith(name + ",")),
      ),
    ).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(demoBasemap))).toBeLessThan(20_000);
  });

  it("keeps provider and engine imports type-only in the map's client graph", () => {
    for (const path of [
      "components/map-canvas.tsx",
      "components/transport-map.tsx",
      "maps/contract.ts",
      "maps/journey.ts",
      "maps/style.ts",
    ]) {
      const code = readFileSync(
        new URL("../src/" + path, import.meta.url),
        "utf8",
      );
      const file = ts.createSourceFile(path, code, ts.ScriptTarget.Latest);
      for (const statement of file.statements) {
        if (
          !ts.isImportDeclaration(statement) ||
          !ts.isStringLiteral(statement.moduleSpecifier)
        )
          continue;
        if (
          /\/(?:search|providers|transport)(?:\/|$)|\.\/(?:server|http)$/.test(
            statement.moduleSpecifier.text,
          )
        )
          expect(statement.importClause?.isTypeOnly, path).toBe(true);
      }
    }
    expect(
      readFileSync(new URL("../src/maps/server.ts", import.meta.url), "utf8"),
    ).toMatch(/^import "server-only";/);
  });
});

it("matches the 22 documented directional patterns independently of provider route order", async () => {
  const expected = {
    "R-101": "HRA HRZ NBN VLL VEL",
    "R-102": "VEL VLL NBN HRZ HRA",
    "S-201": "HRA NBN VEL",
    "S-202": "VEL NBN HRA",
    "R-301": "JAV JAL NBN LHM LHO",
    "R-302": "LHO LHM NBN JAL JAV",
    "S-401": "JAV NBN LHO",
    "S-402": "LHO NBN JAV",
    "R-501": "NBN UDM STU",
    "R-502": "STU UDM NBN",
    "S-601": "NBN STU",
    "S-602": "STU NBN",
    "B-12-f": "HRA NBN LHO",
    "B-12-r": "LHO NBN HRA",
    "B-24-f": "JAV NBN VEH",
    "B-24-r": "VEH NBN JAV",
    "B-31-f": "NBN STU",
    "B-31-r": "STU NBN",
    "T-1-f": "NBN NAM NEM SID",
    "T-1-r": "SID NEM NAM NBN",
    "T-2-f": "NBN PRU SID",
    "T-2-r": "SID PRU NBN",
  };
  const network = await projectNetwork(provider);
  expect(network.routes.features).toHaveLength(22);
  expect(
    Object.fromEntries(
      network.routes.features.map((feature) => [
        feature.id.slice("route:".length),
        feature.properties.stopIds
          .map((id) => id.slice("stop:".length))
          .join(" "),
      ]),
    ),
  ).toEqual(expected);
});

it("only exposes whole map controls outside other touch targets and overlays", () => {
  const viewport = { left: 0, top: 0, right: 320, bottom: 320 };
  const bounds = (left: number, top: number) => ({
    left,
    top,
    right: left + 44,
    bottom: top + 44,
  });
  const targets = [
    { id: "transfer", bounds: bounds(100, 100) },
    { id: "neighbor", bounds: bounds(130, 110) },
    { id: "clear", bounds: bounds(144, 100) },
    { id: "under-overlay", bounds: bounds(250, 250) },
    { id: "clipped", bounds: bounds(-5, 75) },
  ];
  expect([
    ...availableMapTargets(targets, viewport, [bounds(250, 250)]),
  ]).toEqual(["transfer", "clear"]);
  expect([
    ...availableMapTargets([targets[1], targets[0]], viewport, []),
  ]).toEqual(["neighbor"]);
});

it("places the real basemap above the schematic and below all fictional overlays", async () => {
  const network = await projectNetwork(provider);
  const schematic = schematicStyle(network, "light");
  const style = withBasemap(schematic, "light", "https://cedis.example");
  expect(style.sources.protomaps).toEqual({
    type: "vector",
    url: "pmtiles://https://cedis.example/basemap/cedis.pmtiles",
  });
  expect(style.sources.network).toBe(schematic.sources.network);
  const layerIds = style.layers.map(({ id }) => id);
  expect(layerIds.indexOf("paper")).toBeLessThan(
    layerIds.indexOf("basemap-background"),
  );
  expect(layerIds.indexOf("basemap-places_locality")).toBeLessThan(
    layerIds.indexOf("network-rail"),
  );
  expect(layerIds.at(-1)).toBe("journey-tram");
  expect(style.glyphs).toContain("/basemap/fonts/{fontstack}/{range}.pbf");
  expect(style.sprite).toBeUndefined();
});

it("keeps the basemap layer layout stable across both themes and removes icon-based POIs", () => {
  const dark = basemapLayers("dark");
  const light = basemapLayers("light");
  expect(dark.map(({ id }) => id)).toEqual(light.map(({ id }) => id));
  expect(dark.find(({ id }) => id === "basemap-water")?.paint).not.toEqual(
    light.find(({ id }) => id === "basemap-water")?.paint,
  );
  for (const layer of dark.filter((layer) => layer.type === "symbol")) {
    expect(layer.layout?.["icon-image"]).toBeUndefined();
    expect(layer.layout?.["text-font"]).toEqual(["Noto Sans Regular"]);
    expect(layer.id).not.toBe("basemap-pois");
  }
});

it("supports a configurable same-origin PMTiles archive and rejects other origins", () => {
  const origin = "https://cedis.example";
  expect(basemapUrl(origin, "/tiles/czechia.pmtiles")).toBe(
    "pmtiles://https://cedis.example/tiles/czechia.pmtiles",
  );
  expect(() => basemapUrl(origin, "//tiles.example/czechia.pmtiles")).toThrow(
    "app origin",
  );
});

it("registers PMTiles once per MapLibre instance", () => {
  const registrations: string[] = [];
  const first = (scheme: string) => registrations.push(scheme);
  const next = (scheme: string) => registrations.push(scheme);
  registerBasemapProtocol(first);
  registerBasemapProtocol(first);
  registerBasemapProtocol(next);
  expect(registrations).toEqual(["pmtiles", "pmtiles"]);
});
