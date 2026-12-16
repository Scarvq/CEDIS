/** @vitest-environment node */
import { mkdtemp, readdir, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { isPidSearchSuccess } from "../src/journeys/client-response";
import { indexStops, rankStops } from "../src/journeys/stop-ranking";
import {
  createPidReachability,
  traversePlaces,
} from "../src/journeys/pid-reachability";
import { pragueInstant } from "../src/gtfs/pid/service-time";
import type { PlannerStop } from "../src/journeys/contract";
const stops = [
  "Malá Strana",
  "Strančice",
  "Náměstí Míru",
  "Můstek",
  "Muzeum",
  "Horoměřice",
].map((name, i) => ({ name, id: `stop:${i}` })) as PlannerStop[];
describe("passenger stop ranking", () => {
  it("ranks exact and accent-insensitive prefixes above substring matches", () => {
    const index = indexStops(stops);
    expect(rankStops(index, "stran")[0].name).toBe("Strančice");
    expect(rankStops(index, "mustek")[0].name).toBe("Můstek");
    expect(rankStops(index, "mir")[0].name).toBe("Náměstí Míru");
  });
  it("supports a close typo without promoting it above exact names", () => {
    const index = indexStops([...stops, { name: "Muzem", id: "stop:typo" }]);
    expect(rankStops(index, "Muzem").map((s) => s.name)).toEqual([
      "Muzem",
      "Muzeum",
    ]);
  });
  it("uses canonical names and published non-rail line counts to break prefix ties", () => {
    const index = indexStops([
      { id: "stop:a", name: "Stránka", serviceCount: 1 },
      { id: "stop:b", name: "Strančice, nádraží", serviceCount: 7 },
      {
        id: "stop:c",
        name: "Lhota (Kladno)",
        canonicalName: "Lhota",
        locality: "Kladno",
      },
    ]);
    expect(rankStops(index, "stran")[0].name).toBe("Strančice, nádraží");
    expect(rankStops(index, "lhota")[0].locality).toBe("Kladno");
  });
  it("keeps duplicate municipality context and filters only a supplied certain set", () => {
    const index = indexStops([
      { name: "Nádraží", locality: "Praha", id: "stop:a" },
      { name: "Nádraží", locality: "Kladno", id: "stop:b" },
    ]);
    expect(rankStops(index, "nadrazi")).toHaveLength(2);
    expect(rankStops(index, "nadrazi", new Set(["stop:a"]))).toEqual([
      { name: "Nádraží", locality: "Praha", id: "stop:a" },
    ]);
    expect(rankStops(index, "nadrazi", undefined, "stop:a")[0].locality).toBe(
      "Kladno",
    );
  });
});
describe("conservative service horizon", () => {
  it("traverses directed adjacency and terminates through cycles", () => {
    const graph = new Map([
      ["a", new Set(["b"])],
      ["b", new Set(["a", "c"])],
    ]);
    expect([...traversePlaces(graph, "a")]).toEqual(["a", "b", "c"]);
    expect([...traversePlaces(graph, "c")]).toEqual(["c"]);
  });
  it("respects a safe lower bound on transit boardings", () => {
    const graph = new Map([
      ["a", new Set(["route:one"])],
      ["route:one", new Set(["b"])],
      ["b", new Set(["route:two"])],
      ["route:two", new Set(["c"])],
    ]);
    expect(traversePlaces(graph, "a", 1).has("b")).toBe(true);
    expect(traversePlaces(graph, "a", 1).has("c")).toBe(false);
    expect(traversePlaces(graph, "a", 2).has("c")).toBe(true);
  });
  function fixture(disk?: Parameters<typeof createPidReachability>[2]) {
    const groups = ["a", "b", "c", "d"].map(
      (id) => "stop-group:pid:place:" + id,
    );
    const calls = vi.fn(
      (date: string) =>
        new Set(
          date === "2026-12-12"
            ? ["route:one"]
            : date === "2026-12-14"
              ? ["route:two"]
              : [],
        ),
    );
    const topology = vi.fn(() => [
      ["route:one", "stop:a"],
      ["route:one", "stop:b"],
      ["route:two", "stop:b"],
      ["route:two", "stop:c"],
    ]);
    const version = {
      id: "test",
      coverage: { start: "2026-12-01", end: "2026-12-31" },
      pathways: [],
      provider: {
        getRoutes: async () => [],
        getMaximumServiceSecond: () => 90000,
        getPassengerNormalization: () => ({
          byPlace: new Map(groups.map((id, i) => [id, ["stop:" + "abcd"[i]]])),
          evidence: new Map(),
          aliases: new Map(),
        }),
        getReachabilityRoutesOn: calls,
        getReachabilityRouteStops: topology,
        getTransferRules: async () => [],
      },
    };
    const reach = createPidReachability(
      [version] as unknown as Parameters<typeof createPidReachability>[0],
      new Map(),
      disk,
    );
    return { groups, calls, reach, topology };
  }
  it("retains tomorrow and third-day services from Friday evening", async () => {
    const { groups, reach } = fixture();
    const result = await reach(groups[0], pragueInstant("2026-12-11", "23:30"));
    expect(result.certain).toBe(true);
    expect(result.places).toContain(groups[1]);
    expect(result.places).toContain(groups[2]);
    expect(result.places).not.toContain(groups[3]);
  });
  it("reuses the daily projection and cached origin result", async () => {
    const { groups, reach, calls } = fixture();
    const start = pragueInstant("2026-12-11", "23:30");
    await reach(groups[0], start);
    const count = calls.mock.calls.length;
    await reach(groups[0], start + 60);
    await reach(groups[1], start);
    expect(calls.mock.calls.length).toBe(count);
  });
  it("marks an uncovered service horizon uncertain", async () => {
    const { groups, reach } = fixture();
    expect(
      (await reach(groups[0], pragueInstant("2026-12-31", "22:00"))).certain,
    ).toBe(false);
  });
  it("restores a generated projection and invalidates it when its version identity changes", async () => {
    const directory = await mkdtemp(join(tmpdir(), "cedis-reachability-"));
    const start = pragueInstant("2026-12-11", "23:30");
    try {
      const first = fixture({ directory, identity: "version-one" });
      const expected = await first.reach(first.groups[0], start);
      const restored = fixture({ directory, identity: "version-one" });
      expect(await restored.reach(restored.groups[0], start)).toEqual(expected);
      expect(restored.topology).not.toHaveBeenCalled();
      const changed = fixture({ directory, identity: "version-two" });
      await changed.reach(changed.groups[0], start);
      expect(changed.topology).toHaveBeenCalled();
    } finally {
      for (const name of await readdir(directory))
        await unlink(join(directory, name));
      await rmdir(directory);
    }
  });
});

describe("PID rolling-horizon response bounds", () => {
  it("accepts civil display times across the spring DST jump without allowing unbounded values", () => {
    const source = { providerId: "pid", kind: "real" };
    const stop = "stop:pid:version:test:stop";
    const connection = {
      fictional: false,
      id: "journey:pid-test",
      source,
      provenance: { kind: "real", sourceId: "source:pid" },
      stopNames: {},
      fromStopId: stop,
      toStopId: stop,
      serviceDate: "2026-03-27",
      departure: 5818,
      arrival: 5819,
      durationMinutes: 1,
      legs: [
        {
          mode: "metro",
          lineCode: "A",
          tripId: "trip",
          routeId: "route",
          boarding: { stopId: stop, departure: 5818 },
          alighting: { stopId: stop, arrival: 5819 },
          intermediateStops: [],
        },
      ],
      transferCount: 0,
      transfers: [],
    };
    const reply = {
      ok: true,
      fictional: false,
      source,
      connections: [connection],
    };
    expect(isPidSearchSuccess(reply)).toBe(true);
    expect(
      isPidSearchSuccess({
        ...reply,
        connections: [{ ...connection, arrival: 5821 }],
      }),
    ).toBe(false);
  });
});
