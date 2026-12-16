import { describe, expect, it } from "vitest";
import { networkForRoute } from "../src/journeys/networks";
import { journeyHref, readJourneyRoute } from "../src/journeys/route-state";
import { clipPidShape } from "../src/journeys/pid-shape";
import { isPidCatalog } from "../src/journeys/client-response";
import { parsePidQuery, parseQuery } from "../src/journeys/validate";
import { formatJourneyMinute } from "../src/journeys/time";
import type { RouteGeometry } from "../src/transport/network";
import type { PidSearchQuery } from "../src/journeys/passenger-contract";
import { pidRegion } from "../src/maps/pid-region";
import { schematicStyle } from "../src/maps/style";

const from =
  "stop-group:pid:place:000000000000000000000001" as unknown as PidSearchQuery["fromStopId"];
const to =
  "stop-group:pid:place:000000000000000000000002" as unknown as PidSearchQuery["toStopId"];
const query = {
  network: "pid",
  fromStopId: from,
  toStopId: to,
  serviceDate: "2026-12-08",
  departureFromMinutes: 23 * 60 + 55,
  maxTransfers: 3,
  allowedModes: ["metro", "bus"],
} as const;

describe("PID planner isolation", () => {
  it("round-trips the network on Results and Detail independently of the browser preference", () => {
    const href = journeyHref("/spojeni/detail", query, "journey:pid-one");
    const { pathname, searchParams } = new URL(href, "http://localhost");
    expect(networkForRoute(pathname, searchParams, "demo")).toBe("pid");
    expect(readJourneyRoute(searchParams)).toEqual({
      query,
      id: "journey:pid-one",
    });
    searchParams.delete("network");
    expect(readJourneyRoute(searchParams)).toBeUndefined();
    expect(networkForRoute(pathname, searchParams, "pid")).toBe("demo");
  });

  it("rejects raw stops, rail, excess transfers and provider mixing", () => {
    expect(parsePidQuery(query)).toMatchObject(query);
    expect(() =>
      parsePidQuery({ ...query, fromStopId: "stop:pid:U1072Z101P" }),
    ).toThrow("INVALID_STOP_ID");
    expect(() => parsePidQuery({ ...query, allowedModes: ["rail"] })).toThrow(
      "INVALID_MODE",
    );
    expect(() => parsePidQuery({ ...query, maxTransfers: 4 })).toThrow(
      "INVALID_TRANSFER_LIMIT",
    );
    expect(() => parseQuery(query)).toThrow("INVALID_REQUEST");
    expect(formatJourneyMinute(1444)).toBe("00:04 (+1)");
  });

  it("accepts only canonical place IDs in the PID catalog", () => {
    const catalog = {
      ok: true,
      fictional: false,
      health: "degraded",
      calendar: { startDate: "2026-12-08", endDate: "2026-12-21" },
      stops: [{ id: from, name: "Můstek", locality: "Praha" }],
    };
    expect(isPidCatalog(catalog)).toBe(true);
    expect(
      isPidCatalog({
        ...catalog,
        stops: [{ ...catalog.stops[0], id: "stop:pid:U1072Z101P" }],
      }),
    ).toBe(false);
  });
});

describe("PID map geometry", () => {
  const shape: RouteGeometry = {
    id: "shape:test",
    externalId: "test",
    provenance: { kind: "real", sourceId: "source:pid" },
    type: "LineString",
    distances: [0, 100, 200, 300],
    coordinates: [
      [14.419, 50.07],
      [14.42, 50.07],
      [14.421, 50.0705],
      [14.422, 50.0705],
    ],
  };

  it("clips the published shape to the occupied portion through its original curve", () => {
    const points = clipPidShape(shape, [
      { shapeDistance: 50, position: [14.4195, 50.07] },
      { shapeDistance: 250, position: [14.4215, 50.0705] },
    ]);
    expect(points).toHaveLength(4);
    expect(points?.[0][0]).toBeCloseTo(14.4195);
    expect(points?.slice(1, 3)).toEqual(shape.coordinates.slice(1, 3));
    expect(
      clipPidShape(shape, [
        { shapeDistance: 50, position: [14, 50] },
        { shapeDistance: 250, position: [14.4215, 50.0705] },
      ]),
    ).toBeUndefined();
  });

  it("keeps fictional cartography and rail overlays out of the PID style", () => {
    const style = schematicStyle(pidRegion, "dark");
    expect(Object.keys(style.sources)).not.toContain("fictional-region");
    expect(style.layers.map(({ id }) => id)).not.toContain("journey-rail");
    expect(style.layers.map(({ id }) => id)).toContain("journey-metro");
  });
});
