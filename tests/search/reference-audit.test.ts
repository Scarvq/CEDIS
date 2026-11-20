// @vitest-environment node

import { beforeAll, expect, it } from "vitest";
import { ProviderRegistry } from "../../src/providers";
import type { TripWithStopTimes } from "../../src/providers/types";
import { JourneySearchEngine, type SearchQuery } from "../../src/search";
import { createDemoCalendar } from "../../src/transport/demo/materialize";
import type {
  Route,
  StopId,
  TransferRule,
  TransportMode,
} from "../../src/transport/model";

const calendar = createDemoCalendar({
  startDate: "2026-11-20",
  endDate: "2026-11-23",
  weekdays: [1, 5],
});
const provider = new ProviderRegistry(calendar).getProvider();
const engine = new JourneySearchEngine({ calendar });
const dates = ["2026-11-20", "2026-11-21", "2026-11-23"] as const;
let routes: readonly Route[];
let rules: readonly TransferRule[];
const timetable = new Map<string, readonly TripWithStopTimes[]>();

beforeAll(async () => {
  [routes, rules] = await Promise.all([
    provider.getRoutes(),
    provider.getTransferRules(),
  ]);
  for (const date of dates) timetable.set(date, await provider.getTrips(date));
});

interface Ride {
  readonly trip: TripWithStopTimes;
  readonly route: Route;
  readonly from: number;
  readonly to: number;
  readonly departure: number;
  readonly arrival: number;
  readonly minimum?: number;
}

function transferMinimum(stop: StopId, from: TransportMode, to: TransportMode) {
  const specific = rules.find(
    ({ scope }) =>
      scope.kind === "mode-pair-at-stop" &&
      scope.stopId === stop &&
      scope.fromMode === from &&
      scope.toMode === to,
  );
  return (
    specific?.minimumMinutes ??
    rules.find((rule) => rule.scope.kind === "same-stop-default")
      ?.minimumMinutes
  );
}

function reference(query: SearchQuery) {
  const callsByStop = new Map<
    StopId,
    { trip: TripWithStopTimes; route: Route; from: number; departure: number }[]
  >();
  for (const trip of timetable.get(query.serviceDate) ?? []) {
    const route = routes.find((route) => route.id === trip.routeId)!;
    if (query.allowedModes && !query.allowedModes.includes(route.service.mode))
      continue;
    trip.stopTimes.forEach(({ stopId, departure }, from) => {
      if (departure === null || from === trip.stopTimes.length - 1) return;
      const atStop = callsByStop.get(stopId) ?? [];
      atStop.push({ trip, route, from, departure });
      callsByStop.set(stopId, atStop);
    });
  }

  const completed: (readonly Ride[])[] = [];

  // Enumerate all feasible legs for these bounded test cases before comparing
  // any journey metrics. This uses no production pruning or ranking functions.
  function enumerate(
    stop: StopId,
    at: number,
    path: readonly Ride[],
    visited: readonly StopId[],
  ) {
    if (path.length === (query.maxTransfers ?? 2) + 1) return;
    for (const start of callsByStop.get(stop) ?? []) {
      if (
        start.departure < at ||
        path.some((ride) => ride.trip.id === start.trip.id)
      )
        continue;
      const last = path.at(-1);
      const minimum = last
        ? transferMinimum(
            stop,
            last.route.service.mode,
            start.route.service.mode,
          )
        : undefined;
      if (last && (minimum === undefined || start.departure - at < minimum))
        continue;
      const stops = [...visited];
      for (let to = start.from + 1; to < start.trip.stopTimes.length; to++) {
        const call = start.trip.stopTimes[to];
        if (stops.includes(call.stopId)) break;
        stops.push(call.stopId);
        if (call.arrival === null) continue;
        const next = [
          ...path,
          { ...start, to, arrival: call.arrival, minimum },
        ];
        if (call.stopId === query.toStopId) {
          completed.push(next);
          break;
        }
        enumerate(call.stopId, call.arrival, next, stops);
      }
    }
  }
  enumerate(
    query.fromStopId,
    query.departureFromMinutes,
    [],
    [query.fromStopId],
  );

  const ranked = completed
    .map((path) => ({
      path,
      id:
        "journey:" +
        JSON.stringify([
          "cedis-demo",
          query.serviceDate,
          path.map((ride) => [ride.trip.id, ride.from, ride.to]),
        ]),
      departure: path[0].departure,
      arrival: path[path.length - 1].arrival,
      duration: path[path.length - 1].arrival - path[0].departure,
      changes: path.length - 1,
    }))
    .sort(
      (a, b) =>
        a.arrival - b.arrival ||
        a.changes - b.changes ||
        a.duration - b.duration ||
        a.departure - b.departure ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );

  // Earlier entries already won the contract's ordering and exact-metric
  // tie break. Compare against all of them, including dominated journeys.
  return ranked
    .filter((journey, index) => {
      for (let prior = 0; prior < index; prior++) {
        const candidate = ranked[prior];
        if (
          candidate.changes <= journey.changes &&
          candidate.duration <= journey.duration
        )
          return false;
      }
      return true;
    })
    .slice(0, query.maxResults ?? 5);
}

async function compare(query: SearchQuery) {
  const expected = reference(query);
  const actual = await engine.search(query);
  expect(actual.map((journey) => journey.id)).toEqual(
    expected.map((journey) => journey.id),
  );
  for (const [index, route] of actual.entries()) {
    const result = expected[index];
    expect([
      route.departure,
      route.arrival,
      route.durationMinutes,
      route.transferCount,
    ]).toEqual([
      result.departure,
      result.arrival,
      result.duration,
      result.changes,
    ]);
    expect(route.legs).toHaveLength(result.path.length);
    for (const [legNumber, ride] of result.path.entries()) {
      const leg = route.legs[legNumber];
      const board = ride.trip.stopTimes[ride.from];
      const alight = ride.trip.stopTimes[ride.to];
      expect(leg).toMatchObject({
        tripId: ride.trip.id,
        routeId: ride.route.id,
        mode: ride.route.service.mode,
        boarding: { stopId: board.stopId, departure: board.departure },
        alighting: { stopId: alight.stopId, arrival: alight.arrival },
        intermediateStops: ride.trip.stopTimes.slice(ride.from + 1, ride.to),
      });
      if (legNumber === 0) continue;
      const previous = result.path[legNumber - 1];
      expect(route.transfers[legNumber - 1]).toMatchObject({
        stopId: board.stopId,
        arrival: previous.arrival,
        departure: ride.departure,
        waitMinutes: ride.departure - previous.arrival,
        minimumMinutes: ride.minimum,
      });
    }
  }
}

const morning = {
  serviceDate: dates[0],
  departureFromMinutes: 480,
  maxResults: 20,
} as const;

it.each([
  {
    ...morning,
    fromStopId: "stop:HRA",
    toStopId: "stop:VEL",
    maxTransfers: 0,
    allowedModes: ["rail"],
  },
  {
    ...morning,
    fromStopId: "stop:HRA",
    toStopId: "stop:LHO",
    maxTransfers: 1,
    allowedModes: ["rail"],
  },
  {
    ...morning,
    fromStopId: "stop:STU",
    toStopId: "stop:NEM",
    maxTransfers: 1,
    allowedModes: ["rail", "tram"],
  },
  {
    ...morning,
    fromStopId: "stop:VEH",
    toStopId: "stop:SID",
    maxTransfers: 1,
    allowedModes: ["bus", "tram"],
  },
  {
    ...morning,
    fromStopId: "stop:JAV",
    toStopId: "stop:VEH",
    maxTransfers: 0,
    allowedModes: ["bus"],
  },
  {
    ...morning,
    fromStopId: "stop:NBN",
    toStopId: "stop:SID",
    maxTransfers: 0,
    allowedModes: ["tram"],
  },
  {
    ...morning,
    fromStopId: "stop:HRA",
    toStopId: "stop:SID",
    maxTransfers: 1,
    allowedModes: ["rail"],
  },
  {
    ...morning,
    fromStopId: "stop:HRZ",
    toStopId: "stop:SID",
    serviceDate: dates[1],
    maxTransfers: 2,
  },
  {
    ...morning,
    fromStopId: "stop:HRA",
    toStopId: "stop:SID",
    departureFromMinutes: 1320,
    maxTransfers: 2,
  },
] satisfies SearchQuery[])(
  "matches exhaustive enumeration for %o",
  async (query) => {
    await compare(query);
  },
);

const sweep = (
  ["stop:HRA", "stop:STU", "stop:VEH", "stop:SID"] as const
).flatMap((origin) =>
  (["stop:JAL", "stop:PRU", "stop:VLL", "stop:LHO"] as const).flatMap(
    (destination) =>
      [0, 1, 2].map((limit): SearchQuery => ({
        fromStopId: origin,
        toStopId: destination,
        serviceDate: dates[2],
        departureFromMinutes: 20 * 60 + 15,
        maxTransfers: limit,
        maxResults: 3,
      })),
  ),
);

it.each(sweep)(
  "matches an exhaustive late-service sample for %o",
  async (query) => {
    await compare(query);
  },
);

it("is deterministic and isolates concurrent service dates", async () => {
  const query: SearchQuery = {
    ...morning,
    fromStopId: "stop:HRA",
    toStopId: "stop:SID",
    maxTransfers: 1,
    allowedModes: ["rail", "tram"],
  };
  const [first, excluded, following, second] = await Promise.all([
    engine.search(query),
    engine.search({ ...query, serviceDate: dates[1] }),
    engine.search({ ...query, serviceDate: dates[2] }),
    engine.search(query),
  ]);
  expect(first.length).toBeGreaterThan(0);
  expect(second).toEqual(first);
  expect(excluded).toEqual([]);
  expect(following.map((journey) => journey.id)).toEqual(
    first.map((journey) => journey.id.replaceAll(dates[0], dates[2])),
  );
  await expect(
    engine.search({ ...query, serviceDate: "2026-11-24" }),
  ).rejects.toMatchObject({ code: "INVALID_SERVICE_DATE" });
  await expect(
    engine.search({ ...query, serviceDate: "2026-02-30" }),
  ).rejects.toMatchObject({ code: "INVALID_SERVICE_DATE" });
});
