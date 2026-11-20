// @vitest-environment node

import { describe, expect, it, vi } from "vitest";
import { CedisDemoProvider, TransportProviderError } from "../../src/providers";
import {
  demoRoutes,
  demoSource,
  demoStops,
  demoTransferRules,
} from "../../src/transport/demo/catalog";
import * as timetable from "../../src/transport/demo/materialize";

const serviceDate = "2027-02-08";
const calendar = timetable.createDemoCalendar({
  startDate: "2027-01-01",
  endDate: "2027-12-31",
});
const provider = new CedisDemoProvider(calendar);
const provenance = { kind: "fictional", sourceId: "source:cedis-demo" };

describe("demo provider inventory and provenance", () => {
  it("exposes all 16 canonical stops and supports lookup by exact ID", async () => {
    const stops = await provider.getStops();
    expect(stops).toHaveLength(16);
    expect(stops).toEqual(demoStops);
    expect(await provider.getStopById("stop:NBN")).toEqual(
      demoStops.find((stop) => stop.id === "stop:NBN"),
    );
  });

  it("exposes all 22 directional routes with their ordered stop IDs", async () => {
    const routes = await provider.getRoutes();
    expect(routes).toHaveLength(22);
    expect(routes).toEqual(demoRoutes);
    expect(await provider.getRouteById("route:T-1-f")).toMatchObject({
      stopIds: ["stop:NBN", "stop:NAM", "stop:NEM", "stop:SID"],
    });
  });

  it("exposes matching source metadata, region, status and transfer rules", async () => {
    expect(provider.isFictional()).toBe(true);
    expect(provider.isEnabled()).toBe(true);
    expect(provider.getSourceInfo()).toEqual({
      providerId: "cedis-demo",
      regionName: "CEDIS Demo Region",
      kind: "fictional",
      sourceId: "source:cedis-demo",
      sourceVersion: 1,
      documentation: "docs/demo-region.md",
    });
    expect(provider.getSourceInfo().sourceVersion).toBe(demoSource.version);
    expect(await provider.getRegionInfo()).toEqual({
      id: "region:cedis-demo",
      name: "CEDIS Demo Region",
      timeZone: "Europe/Prague",
      provenance,
    });
    expect(await provider.getTransferRules()).toEqual(demoTransferRules);
  });

  it("returns detached arrays and nested records, including provenance", async () => {
    const [stops, routes, trips, rules, departures] = await Promise.all([
      provider.getStops(),
      provider.getRoutes(),
      provider.getTrips(serviceDate),
      provider.getTransferRules(),
      provider.getDeparturesFromStop("stop:NBN", serviceDate, 510, 2),
    ]);
    const region = await provider.getRegionInfo();
    const source = provider.getSourceInfo();

    Reflect.set(stops[0], "name", "Changed");
    Reflect.set(stops[0].modes, "0", "tram");
    Reflect.set(stops[0].provenance, "sourceId", "source:modified");
    expect(Reflect.set(stops, "length", 0)).toBe(true);
    Reflect.set(routes[0].stopIds, "0", "stop:changed");
    Reflect.set(routes[0].service, "mode", "tram");
    Reflect.set(trips[0].stopTimes[0], "departure", 0);
    Reflect.set(
      trips[0].stopTimes[0].provenance,
      "sourceId",
      "source:modified",
    );
    Reflect.set(rules[0].scope, "kind", "changed");
    Reflect.set(departures[0], "departure", 0);
    Reflect.set(region.provenance, "sourceId", "source:modified");
    Reflect.set(source, "providerId", "changed");

    expect(await provider.getStops()).toEqual(demoStops);
    expect(await provider.getStopById("stop:HRA")).toMatchObject({
      name: "Hrádek",
      modes: ["rail", "bus"],
      provenance,
    });
    expect(await provider.getRoutes()).toEqual(demoRoutes);
    expect(await provider.getRouteById("route:R-101")).toMatchObject({
      stopIds: ["stop:HRA", "stop:HRZ", "stop:NBN", "stop:VLL", "stop:VEL"],
    });
    expect(
      (await provider.getTrips(serviceDate))[0].stopTimes[0],
    ).toMatchObject({ departure: 304, provenance });
    expect(await provider.getTransferRules()).toEqual(demoTransferRules);
    expect(
      (
        await provider.getDeparturesFromStop("stop:NBN", serviceDate, 510, 2)
      )[0],
    ).toMatchObject({ departure: 510, provenance });
    expect((await provider.getRegionInfo()).provenance).toEqual(provenance);
    expect(provider.getSourceInfo().providerId).toBe("cedis-demo");
  });

  it("detaches the configured calendar from changes to the caller's object", async () => {
    const callerCalendar = timetable.createDemoCalendar({
      startDate: serviceDate,
      endDate: serviceDate,
      weekdays: [1],
    });
    const instance = new CedisDemoProvider(callerCalendar);
    Reflect.set(callerCalendar.weekdays, "0", 2);
    Reflect.set(callerCalendar, "startDate", "2028-01-01");
    expect(await instance.getTrips(serviceDate)).toHaveLength(576);
  });
});

describe("demo provider trips", () => {
  it("preserves all 576 trips and 1,932 ordered stop-time records from the canonical generator", async () => {
    const expected = timetable.materializeDemoDay(serviceDate, calendar);
    const trips = await provider.getTrips(serviceDate);
    expect(trips).toHaveLength(576);
    expect(
      trips.map(({ stopTimes, ...trip }) => {
        expect(stopTimes.length).toBeGreaterThanOrEqual(2);
        return trip;
      }),
    ).toEqual(expected.trips);

    const calls = trips.flatMap((trip) => trip.stopTimes);
    expect(calls).toHaveLength(1932);
    expect(calls).toEqual(expected.stopTimes);
    expect(trips.every((trip) => trip.provenance.kind === "fictional")).toBe(
      true,
    );
    expect(
      calls.every((call) => call.provenance.sourceId === demoSource.id),
    ).toBe(true);
  });

  it("selects only the requested directional pattern with all intermediate dwell times", async () => {
    const trips = await provider.getTripsByRouteId("route:R-101", serviceDate);
    expect(trips).toHaveLength(17);
    expect(trips.every((trip) => trip.routeId === "route:R-101")).toBe(true);
    const morning = trips.find(
      (trip) => trip.id === "trip:R-101:2027-02-08:03",
    );
    expect(
      morning?.stopTimes.map(({ stopId, arrival, departure }) => [
        stopId,
        arrival,
        departure,
      ]),
    ).toEqual([
      ["stop:HRA", null, 484],
      ["stop:HRZ", 491, 492],
      ["stop:NBN", 499, 501],
      ["stop:VLL", 509, 510],
      ["stop:VEL", 518, null],
    ]);
  });

  it("returns deterministic trip and departure data for repeated queries", async () => {
    expect(await provider.getTrips(serviceDate)).toEqual(
      await provider.getTrips(serviceDate),
    );
    const before = await provider.getDeparturesFromStop(
      "stop:NBN",
      serviceDate,
      510,
      4,
    );
    expect(
      await provider.getDeparturesFromStop("stop:NBN", serviceDate, 510, 4),
    ).toEqual(before);
  });

  it.each(["2027-01-20", "2027-03-28", "2027-07-20", "2027-10-31"])(
    "uses the same Prague clock timetable on %s",
    async (date) => {
      const trips = await provider.getTrips(date);
      expect(trips).toHaveLength(576);
      expect(trips.every((trip) => trip.serviceDate === date)).toBe(true);
      const departures = await provider.getDeparturesFromStop(
        "stop:NBN",
        date,
        510,
        2,
      );
      expect(departures.map((call) => [call.routeId, call.departure])).toEqual([
        ["route:B-31-f", 510],
        ["route:R-301", 510],
      ]);
      expect(departures.every((call) => call.serviceDate === date)).toBe(true);
    },
  );

  it("uses the rolling Prague calendar by default after 2027", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2030-01-01T23:45:00Z"));
      const instance = new CedisDemoProvider();
      const trips = await instance.getTrips("2030-01-02");
      expect(trips).toHaveLength(576);
      expect(trips[0].calendarId).toBe("calendar:cedis-demo:rolling");
      await expect(instance.getTrips("2027-02-08")).rejects.toMatchObject({
        code: "INVALID_SERVICE_DATE",
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns an empty timetable and departure list on a configured non-service day", async () => {
    const weekdays = timetable.createDemoCalendar({
      startDate: serviceDate,
      endDate: "2027-02-09",
      weekdays: [1],
    });
    const instance = new CedisDemoProvider(weekdays);
    expect(await instance.getTrips("2027-02-09")).toEqual([]);
    expect(
      await instance.getDeparturesFromStop("stop:NBN", "2027-02-09", 0, 10),
    ).toEqual([]);
  });
});

describe("boardable departures", () => {
  it("applies the inclusive time filter and limit after chronological and canonical-ID sorting", async () => {
    const departures = await provider.getDeparturesFromStop(
      "stop:NBN",
      serviceDate,
      510,
      4,
    );
    const signature = departures.map(({ routeId, arrival, departure }) => [
      routeId,
      arrival,
      departure,
    ]);
    expect(signature).toEqual([
      ["route:B-31-f", null, 510],
      ["route:R-301", 505, 510],
      ["route:B-12-f", 510, 512],
      ["route:R-302", 509, 512],
    ]);
    expect(
      await provider.getDeparturesFromStop("stop:NBN", serviceDate, 510, 1),
    ).toEqual(departures.slice(0, 1));
    expect(
      await provider.getDeparturesFromStop("stop:NBN", serviceDate, 511, 2),
    ).toEqual(departures.slice(2));
  });

  it("excludes terminal-only arrivals while keeping boardable intermediate calls", async () => {
    const departures = await provider.getDeparturesFromStop(
      "stop:NBN",
      serviceDate,
      0,
      2000,
    );
    expect(
      departures.some(
        (call) =>
          call.routeId === "route:R-101" &&
          call.arrival === 499 &&
          call.departure === 501,
      ),
    ).toBe(true);
    expect(departures.map((call) => call.routeId)).not.toContain("route:S-602");
    expect(departures.map((call) => call.routeId)).not.toContain("route:T-1-r");
    expect(
      departures.every(
        (call) => call.stopId === "stop:NBN" && call.departure !== null,
      ),
    ).toBe(true);
    expect(Object.keys(departures[0]).sort()).toEqual([
      "arrival",
      "departure",
      "id",
      "provenance",
      "routeId",
      "sequence",
      "serviceDate",
      "stopId",
      "tripId",
    ]);
  });

  it("returns the last boardable call and an empty list afterward", async () => {
    expect(
      await provider.getDeparturesFromStop("stop:NEM", serviceDate, 1318, 10),
    ).toMatchObject([{ routeId: "route:T-1-f", departure: 1318, provenance }]);
    expect(
      await provider.getDeparturesFromStop("stop:NEM", serviceDate, 1319, 10),
    ).toEqual([]);
    expect(
      await provider.getDeparturesFromStop("stop:NBN", serviceDate, 1439, 10),
    ).toEqual([]);
  });
});

describe("demo provider query failures", () => {
  it("uses undefined for unknown lookups and empty lists for unknown filters", async () => {
    expect(await provider.getStopById("stop:absent")).toBeUndefined();
    expect(await provider.getRouteById("route:absent")).toBeUndefined();
    expect(
      await provider.getTripsByRouteId("route:absent", serviceDate),
    ).toEqual([]);
    expect(
      await provider.getDeparturesFromStop("stop:absent", serviceDate, 0, 10),
    ).toEqual([]);
  });

  it("rejects malformed identifiers as invalid parameters", async () => {
    await expect(provider.getStopById("stop:")).rejects.toMatchObject({
      code: "INVALID_QUERY_PARAMETERS",
    });
    await expect(provider.getRouteById("route: R-101")).rejects.toMatchObject({
      code: "INVALID_QUERY_PARAMETERS",
    });
  });

  it.each(["2027-02-30", "2027-2-08", "2027-02-08T08:00:00Z", "2028-01-01"])(
    "rejects invalid or out-of-calendar dates %s across dated queries",
    async (date) => {
      const error = {
        name: "TransportProviderError",
        code: "INVALID_SERVICE_DATE",
      };
      await expect(provider.getTrips(date)).rejects.toMatchObject(error);
      await expect(
        provider.getTripsByRouteId("route:absent", date),
      ).rejects.toMatchObject(error);
      await expect(
        provider.getDeparturesFromStop("stop:absent", date, 0, 10),
      ).rejects.toMatchObject(error);
    },
  );

  it.each([-1, 1440, 11.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects fromMinutes %s",
    async (from) => {
      await expect(
        provider.getDeparturesFromStop("stop:NBN", serviceDate, from, 5),
      ).rejects.toMatchObject({ code: "INVALID_QUERY_PARAMETERS" });
    },
  );

  it.each([
    0,
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ])("rejects a departure limit of %s", async (limit) => {
    await expect(
      provider.getDeparturesFromStop("stop:NBN", serviceDate, 0, limit),
    ).rejects.toMatchObject({ code: "INVALID_QUERY_PARAMETERS" });
  });

  it("maps an unexpected timetable failure to a typed safe error", async () => {
    const failure = new Error("internal timetable detail");
    const generator = vi
      .spyOn(timetable, "materializeDemoDay")
      .mockImplementation(() => {
        throw failure;
      });
    try {
      const request = provider.getTrips(serviceDate);
      await expect(request).rejects.toBeInstanceOf(TransportProviderError);
      await expect(request).rejects.toMatchObject({
        code: "PROVIDER_UNAVAILABLE",
        message: "The transport provider could not serve the request.",
        cause: failure,
      });
    } finally {
      generator.mockRestore();
    }
  });
});
