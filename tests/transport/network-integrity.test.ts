// @vitest-environment node

import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import {
  demoRoutes,
  demoSource,
  demoStops,
  demoTransferRules,
} from "../../src/transport/demo/catalog";
import {
  createDemoCalendar,
  createRollingDemoCalendar,
  materializeDemoDay,
} from "../../src/transport/demo/materialize";
import {
  demoOperatingWindow,
  demoTimetableProfiles,
} from "../../src/transport/demo/timetables";
import type { StopTime, TripId } from "../../src/transport/model";

const serviceDate = "2027-02-08";
const calendar = createDemoCalendar({
  startDate: "2027-01-01",
  endDate: "2027-12-31",
});
const day = materializeDemoDay(serviceDate, calendar);
const expectedProvenance = { kind: "fictional", sourceId: "source:cedis-demo" };
const expectedStops = [
  ["HRA", "Hrádek", 49.562, 15.08, ["rail", "bus"]],
  ["HRZ", "Hrádek zastávka", 49.556, 15.14, ["rail"]],
  ["NBN", "Nový Brod, nádraží", 49.55, 15.2, ["rail", "bus", "tram"]],
  ["VLL", "Velín louky", 49.542, 15.27, ["rail"]],
  ["VEL", "Velín", 49.535, 15.34, ["rail"]],
  ["JAV", "Javorov", 49.68, 15.23, ["rail", "bus"]],
  ["JAL", "Javorov lípa", 49.62, 15.215, ["rail"]],
  ["LHM", "Lhotice most", 49.49, 15.175, ["rail"]],
  ["LHO", "Lhotice", 49.43, 15.16, ["rail", "bus"]],
  ["UDM", "Údolní mlýn", 49.51, 15.12, ["rail"]],
  ["STU", "Staré Údolí", 49.47, 15.05, ["rail", "bus"]],
  ["VEH", "Velín, hostinec", 49.536, 15.342, ["bus"]],
  ["NAM", "Nový Brod, náměstí", 49.554, 15.195, ["tram"]],
  ["NEM", "Nový Brod, nemocnice", 49.559, 15.188, ["tram"]],
  ["SID", "Nový Brod, sídliště", 49.565, 15.185, ["tram"]],
  ["PRU", "Nový Brod, průmyslová zóna", 49.542, 15.212, ["tram"]],
];
const expectedPatterns = [
  [
    "R-101",
    "forward",
    "rail",
    "regional",
    "A",
    "HRA HRZ NBN VLL VEL",
    "05:04",
    "0,7/8,15/17,25/26,34",
  ],
  [
    "R-102",
    "reverse",
    "rail",
    "regional",
    "A",
    "VEL VLL NBN HRZ HRA",
    "05:11",
    "0,8/9,16/18,26/27,35",
  ],
  [
    "S-201",
    "forward",
    "rail",
    "express",
    "A",
    "HRA NBN VEL",
    "05:30",
    "0,10/12,25",
  ],
  [
    "S-202",
    "reverse",
    "rail",
    "express",
    "A",
    "VEL NBN HRA",
    "05:35",
    "0,12/14,24",
  ],
  [
    "R-301",
    "forward",
    "rail",
    "regional",
    "B",
    "JAV JAL NBN LHM LHO",
    "05:03",
    "0,10/11,22/27,37/38,48",
  ],
  [
    "R-302",
    "reverse",
    "rail",
    "regional",
    "B",
    "LHO LHM NBN JAL JAV",
    "05:07",
    "0,11/12,22/25,36/37,46",
  ],
  [
    "S-401",
    "forward",
    "rail",
    "express",
    "B",
    "JAV NBN LHO",
    "05:25",
    "0,16/18,34",
  ],
  [
    "S-402",
    "reverse",
    "rail",
    "express",
    "B",
    "LHO NBN JAV",
    "05:23",
    "0,16/18,35",
  ],
  [
    "R-501",
    "forward",
    "rail",
    "regional",
    "C",
    "NBN UDM STU",
    "05:12",
    "0,13/14,26",
  ],
  [
    "R-502",
    "reverse",
    "rail",
    "regional",
    "C",
    "STU UDM NBN",
    "05:02",
    "0,12/13,25",
  ],
  ["S-601", "forward", "rail", "express", "C", "NBN STU", "05:36", "0,18"],
  ["S-602", "reverse", "rail", "express", "C", "STU NBN", "05:32", "0,17"],
  [
    "B-12-f",
    "forward",
    "bus",
    "regional",
    "",
    "HRA NBN LHO",
    "05:12",
    "0,18/20,46",
  ],
  [
    "B-12-r",
    "reverse",
    "bus",
    "regional",
    "",
    "LHO NBN HRA",
    "05:09",
    "0,27/29,48",
  ],
  [
    "B-24-f",
    "forward",
    "bus",
    "regional",
    "",
    "JAV NBN VEH",
    "05:06",
    "0,28/30,51",
  ],
  [
    "B-24-r",
    "reverse",
    "bus",
    "regional",
    "",
    "VEH NBN JAV",
    "05:05",
    "0,22/24,53",
  ],
  ["B-31-f", "forward", "bus", "regional", "", "NBN STU", "05:30", "0,28"],
  ["B-31-r", "reverse", "bus", "regional", "", "STU NBN", "05:15", "0,29"],
  [
    "T-1-f",
    "forward",
    "tram",
    "city",
    "",
    "NBN NAM NEM SID",
    "05:05",
    "0,3/4,7/8,10",
  ],
  [
    "T-1-r",
    "reverse",
    "tram",
    "city",
    "",
    "SID NEM NAM NBN",
    "05:00",
    "0,3/4,7/8,12",
  ],
  ["T-2-f", "forward", "tram", "city", "", "NBN PRU SID", "05:08", "0,4/5,13"],
  ["T-2-r", "reverse", "tram", "city", "", "SID PRU NBN", "05:03", "0,8/9,14"],
];

const callsByTrip = new Map<TripId, StopTime[]>();
for (const call of day.stopTimes) {
  const calls = callsByTrip.get(call.tripId);
  if (calls) calls.push(call);
  else callsByTrip.set(call.tripId, [call]);
}

function formatMinute(minute: number): string {
  return [Math.floor(minute / 60), minute % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

describe("canonical demo catalog", () => {
  it("uses the approved source and exactly the approved stops and coordinates", () => {
    expect(demoSource).toEqual({
      id: "source:cedis-demo",
      kind: "fictional",
      name: "CEDIS Demo Region",
      version: 1,
    });
    expect(
      demoStops.map(({ id, name, latitude, longitude, modes }) => [
        id.slice("stop:".length),
        name,
        latitude,
        longitude,
        modes,
      ]),
    ).toEqual(expectedStops);
    for (const { latitude, longitude } of demoStops) {
      expect(Number.isFinite(latitude) && Math.abs(latitude) <= 90).toBe(true);
      expect(Number.isFinite(longitude) && Math.abs(longitude) <= 180).toBe(
        true,
      );
    }
  });

  it("matches the approved directional stop sequences and exact clock offsets", () => {
    expect(
      demoRoutes.map((route) => {
        const { firstDeparture, durationMinutes, intermediateOffsets } =
          demoTimetableProfiles[route.id];
        return [
          route.id.slice("route:".length),
          route.direction,
          route.service.mode,
          route.service.category,
          route.service.mode === "rail" ? route.service.corridor : "",
          route.stopIds.map((stopId) => stopId.slice("stop:".length)).join(" "),
          formatMinute(firstDeparture),
          [
            0,
            ...intermediateOffsets.map(
              ([arrival, departure]) => arrival + "/" + departure,
            ),
            durationMinutes,
          ].join(","),
        ];
      }),
    ).toEqual(expectedPatterns);
  });

  it("uses only declared stop modes and covers both directions for every line pair", () => {
    const stops = new Map(demoStops.map((stop) => [stop.id, stop]));
    const routes = new Map(demoRoutes.map((route) => [route.id, route]));
    const pairs = [
      ["route:R-101", "route:R-102"],
      ["route:S-201", "route:S-202"],
      ["route:R-301", "route:R-302"],
      ["route:S-401", "route:S-402"],
      ["route:R-501", "route:R-502"],
      ["route:S-601", "route:S-602"],
      ["route:B-12-f", "route:B-12-r"],
      ["route:B-24-f", "route:B-24-r"],
      ["route:B-31-f", "route:B-31-r"],
      ["route:T-1-f", "route:T-1-r"],
      ["route:T-2-f", "route:T-2-r"],
    ] as const;
    expect(pairs.flat().sort()).toEqual(
      demoRoutes.map((route) => route.id).sort(),
    );

    for (const [forwardId, reverseId] of pairs) {
      const forward = routes.get(forwardId)!;
      const reverse = routes.get(reverseId)!;
      expect(forward.direction).toBe("forward");
      expect(reverse.direction).toBe("reverse");
      expect(reverse.stopIds).toEqual([...forward.stopIds].reverse());
      expect(forward.lineCode).toBe(forwardId.slice(6).replace(/-[fr]$/, ""));
      expect(reverse.lineCode).toBe(reverseId.slice(6).replace(/-[fr]$/, ""));
    }

    for (const route of demoRoutes) {
      expect(new Set(route.stopIds).size).toBe(route.stopIds.length);
      for (const id of route.stopIds) {
        expect(stops.get(id)?.modes).toContain(route.service.mode);
      }
    }
    for (const stop of demoStops) {
      const scheduledModes = new Set(
        demoRoutes
          .filter((route) => route.stopIds.includes(stop.id))
          .map((route) => route.service.mode),
      );
      expect(scheduledModes).toEqual(new Set(stop.modes));
    }
  });

  it("keeps every record ID unique and gives it fictional provenance", () => {
    const records = [
      ...demoStops,
      ...demoRoutes,
      ...demoTransferRules,
      calendar,
      ...day.trips,
      ...day.stopTimes,
    ];
    const ids = new Set([demoSource.id, ...records.map((record) => record.id)]);
    expect(ids.size).toBe(records.length + 1);
    for (const record of records) {
      expect(record.provenance).toEqual(expectedProvenance);
    }
    expect(demoTransferRules).toHaveLength(10);
  });

  it("keeps the transport modules dependent only on their local model and data", () => {
    const modules = {
      "model.ts": [],
      "demo/catalog.ts": ["../model"],
      "demo/timetables.ts": ["../model", "./catalog"],
      "demo/materialize.ts": ["../model", "./catalog", "./timetables"],
    };

    for (const [path, allowed] of Object.entries(modules)) {
      const source = readFileSync(
        new URL("../../src/transport/" + path, import.meta.url),
        "utf8",
      );
      const dependencies = ts.preProcessFile(source, true, true);
      expect(
        dependencies.importedFiles.map((entry) => entry.fileName).sort(),
        path,
      ).toEqual(allowed);
      expect(dependencies.referencedFiles, path).toEqual([]);
    }
  });
});

describe("full-service timetable", () => {
  it("materializes exactly 16 stops, 22 patterns, 576 trips and 1,932 stop times", () => {
    expect(demoStops).toHaveLength(16);
    expect(demoRoutes).toHaveLength(22);
    expect(day.trips).toHaveLength(576);
    expect(day.stopTimes).toHaveLength(1932);
  });

  it("maintains referential integrity, route order, positive running and nonnegative dwell", () => {
    const routes = new Map(demoRoutes.map((route) => [route.id, route]));
    const trips = new Set(day.trips.map((trip) => trip.id));
    for (const { tripId } of day.stopTimes)
      expect(trips.has(tripId)).toBe(true);

    for (const trip of day.trips) {
      const route = routes.get(
        trip.routeId as keyof typeof demoTimetableProfiles,
      );
      expect(route).toBeDefined();
      expect(trip.calendarId).toBe(calendar.id);
      expect(trip.serviceDate).toBe(serviceDate);

      const calls = callsByTrip.get(trip.id)!;
      expect(calls.map((call) => call.stopId)).toEqual(route?.stopIds);
      expect(calls.map((call) => call.sequence)).toEqual(
        calls.map((_, sequence) => sequence),
      );
      expect(calls[0].arrival).toBeNull();
      expect(calls.at(-1)?.departure).toBeNull();
      expect(calls.at(-1)!.arrival! - calls[0].departure!).toBe(
        demoTimetableProfiles[
          trip.routeId as keyof typeof demoTimetableProfiles
        ].durationMinutes,
      );
      for (const [sequence, call] of calls.entries()) {
        expect(call.id).toBe(
          "call:" + trip.id.slice("trip:".length) + ":" + sequence,
        );
        if (sequence > 0)
          expect(call.arrival).toBeGreaterThan(calls[sequence - 1].departure!);
        if (sequence > 0 && sequence < calls.length - 1) {
          expect(call.departure).toBeGreaterThanOrEqual(call.arrival!);
        }
        const events = [call.arrival, call.departure].filter(
          (event) => event !== null,
        );
        for (const event of events) {
          expect(Number.isInteger(event)).toBe(true);
          expect(event).toBeGreaterThanOrEqual(demoOperatingWindow.firstMinute);
          expect(event).toBeLessThanOrEqual(demoOperatingWindow.lastMinute);
        }
      }
    }
  });

  it("maintains exact headways and drops trips whose final arrival would exceed 22:00", () => {
    for (const route of demoRoutes) {
      const trips = day.trips.filter((trip) => trip.routeId === route.id);
      const profile = demoTimetableProfiles[route.id];
      const gap = route.service.mode === "tram" ? 15 : 60;
      const expectedTrips =
        route.service.mode === "tram"
          ? route.lineCode === "T-1"
            ? 68
            : 67
          : 17;
      expect(trips, route.id).toHaveLength(expectedTrips);
      expect(profile.headwayMinutes).toBe(gap);

      for (const [slot, trip] of trips.entries()) {
        expect(trip.id).toBe(
          "trip:" +
            route.id.slice(6) +
            ":" +
            serviceDate +
            ":" +
            String(slot).padStart(2, "0"),
        );
        expect(callsByTrip.get(trip.id)?.[0].departure).toBe(
          profile.firstDeparture + slot * gap,
        );
      }
      const lastArrival = callsByTrip.get(trips.at(-1)!.id)!.at(-1)!.arrival!;
      expect(lastArrival).toBeLessThanOrEqual(22 * 60);
      expect(lastArrival + gap).toBeGreaterThan(22 * 60);
    }
  });

  it("keeps regional and express services in order at shared stops on each corridor", () => {
    for (const corridor of ["A", "B", "C"] as const) {
      for (const direction of ["forward", "reverse"] as const) {
        const routeIds = new Set(
          demoRoutes
            .filter(
              (route) =>
                route.service.mode === "rail" &&
                route.service.corridor === corridor &&
                route.direction === direction,
            )
            .map((route) => route.id),
        );
        const services = day.trips
          .filter((trip) =>
            routeIds.has(trip.routeId as keyof typeof demoTimetableProfiles),
          )
          .map((trip) => callsByTrip.get(trip.id)!)
          .sort((a, b) => a[0].departure! - b[0].departure!);

        for (const [index, earlier] of services.slice(0, -1).entries()) {
          const later = services[index + 1];
          for (const first of earlier) {
            const second = later.find((call) => call.stopId === first.stopId);
            if (second)
              expect(first.departure ?? first.arrival).toBeLessThan(
                (second.arrival ?? second.departure)!,
              );
          }
        }
      }
    }
  });

  it("is deterministic and reads no remote data during expansion", () => {
    const fetch = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("Network access is disabled"));
    try {
      expect(materializeDemoDay(serviceDate, calendar)).toEqual(day);
      const anotherCalendar = createDemoCalendar({
        startDate: serviceDate,
        endDate: serviceDate,
      });
      expect(
        materializeDemoDay(serviceDate, anotherCalendar).trips.map(
          (trip) => trip.id,
        ),
      ).toEqual(day.trips.map((trip) => trip.id));
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      fetch.mockRestore();
    }
  });
});

describe("demonstration calendar", () => {
  it.each([
    "2027-2-08",
    "2027-02-30",
    "2027-13-01",
    "2027-01-01T00:00:00Z",
    "0000-01-01",
    "2027-02-29",
  ])("rejects invalid Gregorian input %s", (date) => {
    expect(() => materializeDemoDay(date, calendar)).toThrow(RangeError);
    expect(() =>
      createDemoCalendar({ startDate: date, endDate: "2027-12-31" }),
    ).toThrow(RangeError);
  });

  it("accepts leap days and validates inclusive custom ranges and weekday filters", () => {
    const leapDay = createDemoCalendar({
      startDate: "2028-02-29",
      endDate: "2028-02-29",
    });
    expect(materializeDemoDay("2028-02-29", leapDay).trips).toHaveLength(576);
    expect(() => materializeDemoDay("2028-02-28", leapDay)).toThrow(
      /outside the calendar range/,
    );

    const mondayOnly = createDemoCalendar({
      startDate: "2027-02-08",
      endDate: "2027-02-09",
      weekdays: [1],
    });
    expect(materializeDemoDay("2027-02-08", mondayOnly).trips).toHaveLength(
      576,
    );
    expect(materializeDemoDay("2027-02-09", mondayOnly)).toEqual({
      serviceDate: "2027-02-09",
      trips: [],
      stopTimes: [],
    });
    expect(() =>
      createDemoCalendar({ startDate: "2027-02-09", endDate: "2027-02-08" }),
    ).toThrow(RangeError);
    expect(() =>
      createDemoCalendar({
        startDate: serviceDate,
        endDate: serviceDate,
        weekdays: [1, 1],
      }),
    ).toThrow(RangeError);
  });

  it.each(["2027-01-20", "2027-03-28", "2027-07-20", "2027-10-31"])(
    "preserves Prague daytime clock times on %s, including both DST transition dates",
    (date) => {
      const dated = materializeDemoDay(date, calendar);
      expect(dated.trips).toHaveLength(576);
      expect(
        dated.stopTimes.map(({ arrival, departure }) => [arrival, departure]),
      ).toEqual(
        day.stopTimes.map(({ arrival, departure }) => [arrival, departure]),
      );
    },
  );

  it("rolls 366 days each way from Prague's local date even after 2027", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2030-01-01T23:45:00Z"));
      expect(createRollingDemoCalendar()).toMatchObject({
        id: "calendar:cedis-demo:rolling",
        timeZone: "Europe/Prague",
        startDate: "2029-01-01",
        endDate: "2031-01-03",
        weekdays: [1, 2, 3, 4, 5, 6, 7],
      });
      const before = materializeDemoDay("2030-06-15");
      expect(before.trips).toHaveLength(576);
      expect(
        before.trips.every(
          (trip) => trip.calendarId === "calendar:cedis-demo:rolling",
        ),
      ).toBe(true);
      vi.setSystemTime(new Date("2030-01-02T23:45:00Z"));
      expect(materializeDemoDay("2030-06-15")).toEqual(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("produces the same records on hosts with different timezones", () => {
    try {
      vi.stubEnv("TZ", "Pacific/Auckland");
      const east = materializeDemoDay(serviceDate, calendar);
      vi.stubEnv("TZ", "America/Los_Angeles");
      expect(materializeDemoDay(serviceDate, calendar)).toEqual(east);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
