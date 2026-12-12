import { describe, expect, it, vi } from "vitest";
import {
  spatialWalkingCandidates,
  type WalkingCandidate,
  type WalkingEndpoint,
} from "../src/gtfs/pid/walking-candidates";
import {
  evaluatePedestrianRoute,
  indexPrecomputedWalkingGraph,
  type PedestrianDataset,
  type PedestrianResult,
  type SerializedWalkingGraph,
} from "../src/gtfs/pid/walking-graph";
import {
  collectPedestrianPaths,
  pedestrianCoverage,
  walkingCacheKey,
} from "../src/gtfs/pid/walking-generation";
import type { WalkingLink } from "../src/gtfs/pid/walking";

function pole(
  id: string,
  lon: number,
  options: Partial<WalkingEndpoint> = {},
): WalkingEndpoint {
  return {
    stop: `stop:pid:${id}`,
    pole: id,
    place: "stop-group:pid:test",
    node: "104",
    name: "Test",
    municipality: "Praha",
    point: [lon, 50.07],
    kind: "platform",
    lines: ["tram:11"],
    ...options,
  };
}

const a = pole("101", 14.44021);
const b = pole("102", 14.44101, { lines: ["bus:124"] });
const pair = spatialWalkingCandidates([a, b])[0];

const routed: PedestrianResult = {
  result: "routed",
  distanceMetres: 57,
  durationSeconds: 73,
  steps: false,
  geometry: [pair.from.point, pair.to.point],
  osmWays: [42],
};
const dataset: PedestrianDataset = {
  source: "https://download.geofabrik.de/example.osm.pbf",
  extractDate: "2026-12-07",
  osmSha256: "a".repeat(64),
  configSha256: "b".repeat(64),
  boundarySha256: "c".repeat(64),
  accessSha256: "d".repeat(64),
  engineVersion: "3.9.3",
};

describe("PID walking candidates", () => {
  it("finds distinct directed pairs across grid cells without using proximity as evidence", () => {
    const unrelated = pole("201", 14.44025, {
      place: "stop-group:pid:other",
      node: "201",
      name: "Elsewhere",
      lines: ["bus:1"],
    });
    const far = pole("103", 14.455, { lines: ["bus:10"] });
    expect(
      spatialWalkingCandidates([a, b, unrelated, far]).map(({ from, to }) => [
        from.pole,
        to.pole,
      ]),
    ).toEqual([
      [b.pole, a.pole],
      [a.pole, b.pole],
    ]);
  });

  it("requires a named cross-mode street connection or a shared official station node", () => {
    const renamed = {
      ...b,
      place: "stop-group:pid:other" as const,
      node: "new",
    };
    expect(spatialWalkingCandidates([a, renamed])[0].context).toBe(
      "nearby-modes",
    );
    expect(
      spatialWalkingCandidates([a, { ...renamed, name: "Different" }]),
    ).toEqual([]);
    const entrance = pole("ENT", 14.4404, {
      kind: "entrance",
      place: undefined,
      lines: [],
    });
    expect(spatialWalkingCandidates([a, entrance])[0].context).toBe(
      "station-node",
    );
  });

  it("uses the extract polygon and excludes holes", () => {
    const touches = pedestrianCoverage(
      JSON.stringify({
        type: "Polygon",
        coordinates: [
          [
            [0, 0],
            [3, 0],
            [3, 3],
            [0, 3],
            [0, 0],
          ],
          [
            [1, 1],
            [2, 1],
            [2, 2],
            [1, 2],
            [1, 1],
          ],
        ],
      }),
    );
    expect(touches([0.5, 0.5])).toBe(true);
    expect(touches([1.5, 1.5])).toBe(false);
    expect(touches([4, 4])).toBe(false);
  });
});

describe("PID Valhalla path validation", () => {
  it("uses CEDIS walking time and keeps accessibility unknown without positive evidence", () => {
    expect(evaluatePedestrianRoute(pair, routed, "test")).toMatchObject({
      segment: { accessibility: "unknown", seconds: 132, distanceMetres: 57 },
    });
    expect(
      evaluatePedestrianRoute(pair, { ...routed, steps: true }, "test"),
    ).toMatchObject({ segment: { accessibility: "inaccessible" } });
  });

  it("enforces explicit OSM restrictions and detects steps even when Valhalla omits those flags", () => {
    expect(
      evaluatePedestrianRoute(pair, routed, "test", {
        restricted: new Set([42]),
        steps: new Set(),
      }),
    ).toEqual({ reason: "restricted-osm-way" });
    expect(
      evaluatePedestrianRoute(pair, routed, "test", {
        restricted: new Set(),
        steps: new Set([42]),
      }),
    ).toMatchObject({ segment: { accessibility: "inaccessible" } });
  });

  it("rejects unroutable, snapped, collapsed and implausible street links", () => {
    expect(
      evaluatePedestrianRoute(pair, { result: "no-path", code: 171 }, "test"),
    ).toEqual({ reason: "no-path" });
    expect(
      evaluatePedestrianRoute(
        pair,
        { ...routed, geometry: [[14.442, 50.07], pair.to.point] },
        "test",
      ),
    ).toEqual({ reason: "unsafe-snap" });
    expect(
      evaluatePedestrianRoute(
        pair,
        { ...routed, geometry: [pair.to.point], durationSeconds: 0 },
        "test",
      ),
    ).toEqual({ reason: "collapsed-shortcut" });
    const detour = {
      ...routed,
      distanceMetres: 279,
      geometry: [
        pair.from.point,
        [14.44101, 50.071],
        [14.44021, 50.071],
        pair.to.point,
      ] as const,
    };
    expect(evaluatePedestrianRoute(pair, detour, "test")).toEqual({
      reason: "detour",
    });
    expect(
      evaluatePedestrianRoute(
        pair,
        { ...routed, durationSeconds: 900 },
        "test",
      ),
    ).toEqual({ reason: "duration" });
  });
});

describe("PID precomputed walking graph", () => {
  const edge: WalkingLink = {
    from: a.stop,
    to: b.stop,
    seconds: 192,
    evidence: ["valhalla:test"],
    kinds: ["valhalla-pedestrian-route"],
    confidence: "estimated",
    accessibility: "unknown",
    distanceMetres: 57,
    distanceBasis: "routed-or-published",
  };
  const graph: SerializedWalkingGraph = {
    schema: 1,
    snapshotId: "pid-v1",
    validFrom: "2026-12-08",
    validThrough: "2026-12-21",
    dataset,
    links: [edge],
  };
  it("indexes only a complete graph for the exact snapshot and keeps directions separate", () => {
    const { index } = indexPrecomputedWalkingGraph(graph, "pid-v1");
    expect(index.get(a.stop)?.get(b.stop)).toBe(edge);
    expect(index.get(b.stop)).toBeUndefined();
    expect(() => indexPrecomputedWalkingGraph(graph, "pid-v2")).toThrow(
      "qualified snapshot",
    );
    expect(() =>
      indexPrecomputedWalkingGraph({ ...graph, links: [edge, edge] }, "pid-v1"),
    ).toThrow("Duplicate");
  });
});

describe("PID pedestrian graph incremental generation", () => {
  it("reuses unchanged pole routes and recomputes when a platform or OSM version changes", async () => {
    const route = vi.fn(async () => routed);
    const first = await collectPedestrianPaths(
      [pair],
      dataset,
      new Map(),
      route,
    );
    expect(first.computed).toBe(1);
    const same = {
      ...pair,
      from: { ...pair.from, stop: "stop:pid:rebased" },
    } as WalkingCandidate;
    expect(
      (await collectPedestrianPaths([same], dataset, first.cache, route))
        .cacheHits,
    ).toBe(1);
    const moved = {
      ...pair,
      from: { ...pair.from, point: [14.44, 50.07] as const },
    };
    expect(
      (await collectPedestrianPaths([moved], dataset, first.cache, route))
        .computed,
    ).toBe(1);
    expect(
      walkingCacheKey(dataset, {
        ...pair,
        from: { ...pair.from, parent: "stop:pid:M" },
      }),
    ).not.toBe(walkingCacheKey(dataset, pair));
    expect(
      (
        await collectPedestrianPaths(
          [pair],
          { ...dataset, osmSha256: "f".repeat(64) },
          first.cache,
          route,
        )
      ).computed,
    ).toBe(1);
    expect(route).toHaveBeenCalledTimes(3);
  });

  it("propagates unavailable routing and preserves the supplied successful cache", async () => {
    const cache = new Map([[walkingCacheKey(dataset, pair), routed]]);
    await expect(
      collectPedestrianPaths(
        [pair, { ...pair, from: pair.to, to: pair.from }],
        dataset,
        cache,
        async () => {
          throw new Error("Valhalla unavailable");
        },
      ),
    ).rejects.toThrow("Valhalla unavailable");
    expect(cache.size).toBe(1);
  });
});
