// @vitest-environment node

import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { messages } from "../src/i18n";
import { handleMapRequest, projectNetwork } from "../src/maps/http";
import { journeyLines, journeyRoles } from "../src/maps/journey";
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
