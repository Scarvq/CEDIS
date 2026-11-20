// @vitest-environment node

import { describe, expect, it } from "vitest";
import {
  demoRoutes,
  demoTransferRules,
} from "../../src/transport/demo/catalog";
import {
  createDemoCalendar,
  materializeDemoDay,
} from "../../src/transport/demo/materialize";
import type { RouteId, StopId, TransportMode } from "../../src/transport/model";

type ClockTime = `${number}:${number}`;
type LegFixture = readonly [
  routeId: RouteId,
  boardAt: StopId,
  departure: ClockTime,
  alightAt: StopId,
  arrival: ClockTime,
];

const serviceDate = "2027-02-08";
const day = materializeDemoDay(
  serviceDate,
  createDemoCalendar({
    startDate: serviceDate,
    endDate: serviceDate,
  }),
);
const tripsById = new Map(day.trips.map((trip) => [trip.id, trip]));

function minute(time: ClockTime): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function findLeg([routeId, boardAt, departure, alightAt, arrival]: LegFixture) {
  const board = day.stopTimes.find(
    (call) =>
      call.stopId === boardAt &&
      call.departure === minute(departure) &&
      tripsById.get(call.tripId)?.routeId === routeId,
  );
  if (!board)
    throw new Error(`No boarding at ${boardAt} on ${routeId} at ${departure}.`);
  const alight = day.stopTimes.find(
    (call) =>
      call.tripId === board.tripId &&
      call.sequence > board.sequence &&
      call.stopId === alightAt,
  );
  if (!alight)
    throw new Error(`No later call at ${alightAt} on ${board.tripId}.`);
  expect(alight.arrival).toBe(minute(arrival));
  const mode = demoRoutes.find((route) => route.id === routeId)!.service.mode;
  return { board, alight, mode };
}

function checkTransfer(
  inbound: ReturnType<typeof findLeg>,
  outbound: ReturnType<typeof findLeg>,
) {
  expect(inbound.alight.stopId).toBe(outbound.board.stopId);
  expect(inbound.alight.tripId).not.toBe(outbound.board.tripId);
  const rule = demoTransferRules.find(
    ({ scope }) =>
      scope.kind === "mode-pair-at-stop" &&
      scope.stopId === inbound.alight.stopId &&
      scope.fromMode === inbound.mode &&
      scope.toMode === outbound.mode,
  );
  expect(rule).toBeDefined();

  const minimum = rule!.minimumMinutes;
  const wait = outbound.board.departure! - inbound.alight.arrival!;
  return { minimum, wait, feasible: wait >= minimum };
}

describe("Nový Brod interchange", () => {
  it("defines six minutes for every ordered mode pair and the same-stop default", () => {
    const modes: readonly TransportMode[] = ["rail", "bus", "tram"];
    expect(demoTransferRules).toContainEqual({
      id: "transfer:same-stop-default",
      minimumMinutes: 6,
      scope: { kind: "same-stop-default" },
      provenance: { kind: "fictional", sourceId: "source:cedis-demo" },
    });
    const hubRules = demoTransferRules.filter(
      (rule) => rule.scope.kind === "mode-pair-at-stop",
    );
    expect(
      hubRules.map((rule) => [rule.id, rule.scope, rule.minimumMinutes]),
    ).toEqual(
      modes.flatMap((fromMode) =>
        modes.map((toMode) => [
          "transfer:NBN:" + fromMode + ":" + toMode,
          { kind: "mode-pair-at-stop", stopId: "stop:NBN", fromMode, toMode },
          6,
        ]),
      ),
    );
  });

  it("accepts an exact six-minute bus-to-bus transfer", () => {
    const inbound = findLeg([
      "route:B-12-f",
      "stop:HRA",
      "08:12",
      "stop:NBN",
      "08:30",
    ]);
    const outbound = findLeg([
      "route:B-24-f",
      "stop:NBN",
      "08:36",
      "stop:VEH",
      "08:57",
    ]);
    expect(checkTransfer(inbound, outbound)).toEqual({
      minimum: 6,
      wait: 6,
      feasible: true,
    });
  });

  it("rejects a scheduled bus-to-rail connection with only five minutes", () => {
    const inbound = findLeg([
      "route:B-31-r",
      "stop:STU",
      "08:15",
      "stop:NBN",
      "08:44",
    ]);
    const outbound = findLeg([
      "route:S-202",
      "stop:NBN",
      "08:49",
      "stop:HRA",
      "08:59",
    ]);
    expect(checkTransfer(inbound, outbound)).toEqual({
      minimum: 6,
      wait: 5,
      feasible: false,
    });
  });

  it("misses the 08:50 tram and boards the next eligible T-1 at 09:05", () => {
    const train = findLeg([
      "route:S-602",
      "stop:STU",
      "08:32",
      "stop:NBN",
      "08:49",
    ]);
    const missed = findLeg([
      "route:T-1-f",
      "stop:NBN",
      "08:50",
      "stop:NEM",
      "08:57",
    ]);
    const following = findLeg([
      "route:T-1-f",
      "stop:NBN",
      "09:05",
      "stop:NEM",
      "09:12",
    ]);
    expect(train.board.departure! - minute("08:30")).toBe(2);
    expect(checkTransfer(train, missed)).toEqual({
      minimum: 6,
      wait: 1,
      feasible: false,
    });
    expect(checkTransfer(train, following)).toEqual({
      minimum: 6,
      wait: 16,
      feasible: true,
    });
    expect(following.alight.arrival! - train.board.departure!).toBe(40);

    const eligibleDepartures = day.stopTimes.flatMap((call) =>
      call.stopId === "stop:NBN" &&
      call.departure !== null &&
      call.departure >= train.alight.arrival! + 6 &&
      tripsById.get(call.tripId)?.routeId === "route:T-1-f"
        ? [call.departure]
        : [],
    );
    expect(Math.min(...eligibleDepartures)).toBe(minute("09:05"));
  });
});

describe("approved sample journeys", () => {
  it("Journey A fits the exact rail-only connection and 11-minute interchange", () => {
    const first = findLeg([
      "route:R-101",
      "stop:HRA",
      "08:04",
      "stop:NBN",
      "08:19",
    ]);
    const second = findLeg([
      "route:R-301",
      "stop:NBN",
      "08:30",
      "stop:LHO",
      "08:51",
    ]);
    expect([first.mode, second.mode]).toEqual(["rail", "rail"]);
    expect(first.board.departure! - minute("08:00")).toBe(4);
    expect(checkTransfer(first, second)).toEqual({
      minimum: 6,
      wait: 11,
      feasible: true,
    });
    expect(second.alight.arrival! - first.board.departure!).toBe(47);
    const alternative = findLeg([
      "route:B-12-f",
      "stop:HRA",
      "08:12",
      "stop:LHO",
      "08:58",
    ]);
    expect(alternative.alight.arrival! - second.alight.arrival!).toBe(7);
  });

  it("Journey B fits the exact rail-to-tram connection and eight-minute interchange", () => {
    const train = findLeg([
      "route:R-502",
      "stop:STU",
      "08:02",
      "stop:NBN",
      "08:27",
    ]);
    const tram = findLeg([
      "route:T-1-f",
      "stop:NBN",
      "08:35",
      "stop:NEM",
      "08:42",
    ]);
    expect([train.mode, tram.mode]).toEqual(["rail", "tram"]);
    expect(train.board.departure! - minute("08:00")).toBe(2);
    expect(checkTransfer(train, tram)).toEqual({
      minimum: 6,
      wait: 8,
      feasible: true,
    });
    expect(tram.alight.arrival! - train.board.departure!).toBe(40);
  });

  it("Journey C stays on one bus with a two-minute dwell and zero transfers", () => {
    const bus = findLeg([
      "route:B-24-f",
      "stop:JAV",
      "08:06",
      "stop:VEH",
      "08:57",
    ]);
    expect(bus.mode).toBe("bus");
    expect(bus.board.tripId).toBe(bus.alight.tripId);
    expect(bus.board.departure! - minute("08:00")).toBe(6);
    expect(bus.alight.arrival! - bus.board.departure!).toBe(51);
    expect(
      day.stopTimes.find(
        (call) =>
          call.tripId === bus.board.tripId && call.stopId === "stop:NBN",
      ),
    ).toMatchObject({
      sequence: 1,
      arrival: minute("08:34"),
      departure: minute("08:36"),
    });
  });

  it("has the direct train with its exact intermediate dwell", () => {
    const train = findLeg([
      "route:R-501",
      "stop:NBN",
      "08:12",
      "stop:STU",
      "08:38",
    ]);
    expect(train.board.departure! - minute("08:10")).toBe(2);
    expect(train.alight.arrival! - train.board.departure!).toBe(26);
    expect(
      day.stopTimes.find(
        (call) =>
          call.tripId === train.board.tripId && call.stopId === "stop:UDM",
      ),
    ).toMatchObject({ arrival: minute("08:25"), departure: minute("08:26") });
  });

  it("has the direct bus with no intermediate stop", () => {
    const bus = findLeg([
      "route:B-31-f",
      "stop:NBN",
      "08:30",
      "stop:STU",
      "08:58",
    ]);
    expect(bus.board.departure! - minute("08:25")).toBe(5);
    expect(bus.alight.arrival! - bus.board.departure!).toBe(28);
    expect(bus.alight.sequence - bus.board.sequence).toBe(1);
  });
});

describe("last service boundary", () => {
  it("boards the last service of the day at the hospital at 21:58", () => {
    const last = findLeg([
      "route:T-1-f",
      "stop:NEM",
      "21:58",
      "stop:SID",
      "22:00",
    ]);
    const departures = day.stopTimes.flatMap(({ departure }) =>
      departure === null ? [] : [departure],
    );
    expect(Math.max(...departures)).toBe(last.board.departure);
    expect(
      day.stopTimes.find(
        (call) => call.tripId === last.board.tripId && call.sequence === 0,
      ),
    ).toMatchObject({ stopId: "stop:NBN", departure: minute("21:50") });
  });

  it("has no remaining same-day first leg from the hospital at 21:59", () => {
    const eligible = day.stopTimes.filter(
      (call) =>
        call.stopId === "stop:NEM" &&
        call.departure !== null &&
        call.departure >= minute("21:59"),
    );
    expect(eligible).toEqual([]);
  });

  it("includes the terminal arrival at exactly 22:00 and none afterward", () => {
    const arrivals = day.stopTimes.flatMap(({ arrival }) =>
      arrival === null ? [] : [arrival],
    );
    expect(Math.max(...arrivals)).toBe(minute("22:00"));
    expect(
      day.stopTimes.filter((call) => call.arrival === minute("22:00")),
    ).toEqual([
      expect.objectContaining({
        tripId: "trip:T-1-f:2027-02-08:67",
        stopId: "stop:SID",
        departure: null,
      }),
    ]);
  });
});
