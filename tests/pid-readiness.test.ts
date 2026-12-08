/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import type {
  RouteId,
  ServiceDate,
  StopId,
  TripId,
} from "../src/transport/model";
import type {
  CallPermission,
  NetworkMode,
  NetworkRoute,
  NetworkStop,
  NetworkStopTime,
  NetworkTransfer,
  StopGroup,
} from "../src/transport/network";
import {
  parsePidStopCatalog,
  type CatalogSource,
} from "../src/gtfs/pid/catalog";
import {
  reconcileStops,
  resolvePassengerStops,
  type PidStopEvidence,
} from "../src/gtfs/pid/normalize";
import {
  searchPidProbe,
  type ScheduledTrip,
} from "../src/gtfs/pid/routing-probe";
import {
  gtfsServiceStart,
  pragueCivilTime,
  pragueInstant,
  serviceWindows,
} from "../src/gtfs/pid/service-time";
import { createTransferIndex } from "../src/gtfs/pid/transfers";

import { assignPlaceIds } from "../src/gtfs/pid/place-identity";
import {
  datedStopStart,
  buildStopValidity,
} from "../src/gtfs/pid/stop-validity";
import { buildWalkingLinks } from "../src/gtfs/pid/walking";
import { searchPassengerTimetable } from "../src/gtfs/pid/passenger-routing";

const provenance = { kind: "real", sourceId: "source:pid" } as const;
const source: CatalogSource = {
  url: "https://data.pid.cz/stops/json/stops.json",
  publisher: "Fixture",
  license: "CC BY 4.0",
  sha256: "",
  bytes: 0,
  retrievedAt: "2026-12-06T09:00:00Z",
  publishedAt: "2026-12-06T04:11:48",
};
const stopId = (id: string): StopId => `stop:pid:${id}`;
const routeId = (id: string): RouteId => `route:pid:${id}`;
const tripId = (id: string): TripId => `trip:pid:${id}`;

function published(
  name: string,
  node: number,
  poles: readonly (readonly string[])[],
  opts: { train?: boolean; latitude?: number } = {},
) {
  const lat = opts.latitude ?? 50.08;
  return {
    name,
    uniqueName: name,
    districtCode: "AB",
    municipality: "Praha",
    node,
    avgLat: lat,
    avgLon: 14.43,
    isTrain: opts.train,
    stops: poles.map((ids, i) => ({
      id: node + "/" + (i + 1),
      platform: "M" + (i + 1),
      lat,
      lon: 14.43,
      gtfsIds: ids,
      lines: [
        { name: i < 2 ? "A" : "B", type: opts.train ? "train" : "metro" },
      ],
    })),
  };
}

function evidence(
  id: string,
  changes: Partial<NetworkStop> = {},
  passenger = true,
): PidStopEvidence {
  return {
    stop: {
      id: stopId(id),
      externalId: id,
      provenance,
      name: "Můstek",
      kind: "platform",
      latitude: 50.08,
      longitude: 14.43,
      platform: "M1",
      modes: ["metro"],
      ...changes,
    },
    passenger,
  };
}

function fixture() {
  const publishedStations = [
    published("Můstek", 1072, [["A1", "A1P"], ["A2"], ["B1"], ["B2"]]),
    published("Náměstí", 237, [["TR"]]),
    {
      ...published("Moráň", 237, [["BU"]]),
      stops: [
        { id: "237/2", lat: 50.08, lon: 14.43, gtfsIds: ["BU"], lines: [] },
      ],
    },
    published("Nádraží", 142, [["RAIL"]], { train: true }),
    published("Nádraží", 143, [["BUS2"]], { latitude: 49 }),
  ];
  const catalog = parsePidStopCatalog(
    {
      generatedAt: source.publishedAt,
      dataFormatVersion: "3",
      stopGroups: publishedStations,
    },
    source,
  );
  const records = [
    evidence("station", { kind: "station" }, false),
    ...["A1", "A1P", "A2", "B1", "B2"].map((id, i) =>
      evidence(id, {
        parentId: stopId("station"),
        platform: "M" + (i === 0 ? 1 : i),
        fareZone: i === 1 ? "0" : "P",
      }),
    ),
    evidence("TR", { name: "Náměstí", modes: ["tram"] }),
    evidence("BU", { name: "Moráň", modes: ["bus"] }),
    evidence("RAIL", { name: "Nádraží", modes: ["rail"] }),
    evidence("BUS2", { name: "Nádraží", modes: ["bus"], latitude: 49 }),
    evidence("TPASS", { name: "Průjezd", modes: ["rail"] }, false),
  ];
  const previous: StopGroup = {
    id: "stop-group:pid:node-only",
    name: "Náměstí",
    stopIds: [stopId("TR"), stopId("BU")],
    latitude: 50.08,
    longitude: 14.43,
    modes: ["tram", "bus"],
  };
  return {
    catalog,
    records,
    normalized: reconcileStops(catalog, records, [previous]),
  };
}

describe("PID published stop catalog", () => {
  it("resolves a Metro A/B station into directional platforms without merging records", () => {
    const { catalog, normalized } = fixture();
    const [mustek] = catalog.places;
    expect(
      mustek.poles.map(({ platform, lines }) => [platform, lines[0].name]),
    ).toEqual([
      ["M1", "A"],
      ["M2", "A"],
      ["M3", "B"],
      ["M4", "B"],
    ]);
    expect(resolvePassengerStops(normalized, mustek.id)).toHaveLength(5);
    expect(resolvePassengerStops(normalized, stopId("station"))).toEqual(
      resolvePassengerStops(normalized, mustek.id),
    );
    expect(normalized.aliases.get(stopId("A1"))).toEqual(
      new Set([stopId("A1P")]),
    );
    expect(normalized.evidence.get(stopId("A1P"))?.stop.fareZone).toBe("0");
    expect(normalized.counts).toMatchObject({
      multiIdPoles: 1,
      tariffVariantPoles: 1,
      groupsWithTariffVariants: 1,
    });
  });

  it("separates same-node names, repeated names and railway helpers", () => {
    const { catalog, normalized } = fixture();
    const [, square, moran, rail, road] = catalog.places;
    expect(square.node).toBe(moran.node);
    expect(normalized.comparisons).toMatchObject([
      {
        state: "ambiguous",
        published: [expect.any(String), expect.any(String)],
      },
    ]);
    expect(
      resolvePassengerStops(normalized, "stop-group:pid:node-only"),
    ).toEqual([]);
    expect(resolvePassengerStops(normalized, square.id)).toEqual([
      stopId("TR"),
    ]);
    expect(resolvePassengerStops(normalized, moran.id)).toEqual([stopId("BU")]);
    expect(rail.uniqueName).toBe(road.uniqueName);
    expect(resolvePassengerStops(normalized, rail.id)).toEqual([
      stopId("RAIL"),
    ]);
    expect(resolvePassengerStops(normalized, road.id)).toEqual([
      stopId("BUS2"),
    ]);
    expect(resolvePassengerStops(normalized, stopId("TPASS"))).toEqual([]);
    expect(normalized.counts).toMatchObject({
      duplicateNames: 1,
      helpersWithTPrefix: 1,
    });
  });

  it("records a known pole match but withholds a moved dated record from routing", () => {
    const stop = evidence("A1_261213", { latitude: 50.09 });
    const data = published("Můstek", 1072, [["A1_261213"]]);
    const catalog = parsePidStopCatalog(
      {
        generatedAt: source.publishedAt,
        dataFormatVersion: "3",
        stopGroups: [data],
      },
      source,
    );
    const network = reconcileStops(catalog, [stop], []);
    expect(network.matches.get(stop.stop.id)?.state).toBe("exact");
    expect(network.quarantined.has(stop.stop.id)).toBe(true);
    expect(resolvePassengerStops(network, stop.stop.id)).toEqual([]);
  });

  it("keeps conflicting identifiers ambiguous and corroborates a nearby ASW-only pole", () => {
    const { catalog } = fixture();
    const local = { ...evidence("extra"), nodeId: "1072", poleId: "1" };
    const moved = {
      ...evidence("moved", { latitude: 49 }),
      nodeId: "1072",
      poleId: "1",
    };
    const conflict = { ...evidence("A2"), nodeId: "1072", poleId: "1" };
    const normalized = reconcileStops(catalog, [local, moved, conflict], []);
    expect(normalized.matches.get(local.stop.id)).toMatchObject({
      state: "confident",
    });
    expect(normalized.matches.get(moved.stop.id)).toMatchObject({
      state: "ambiguous",
    });
    expect(normalized.matches.get(conflict.stop.id)).toMatchObject({
      state: "ambiguous",
    });
    expect(resolvePassengerStops(normalized, moved.stop.id)).toEqual([]);
  });
});

describe("Prague civil and GTFS service dates", () => {
  it.each([
    ["2026-12-06", "23:50", 85_800],
    ["2026-12-07", "00:05", 86_700],
    ["2026-12-07", "00:30", 88_200],
    ["2026-12-07", "01:30", 91_800],
  ])("includes December 6 service for a %s %s search", (date, time, offset) => {
    const start = pragueInstant(date, time);
    const windows = serviceWindows(start, start + 3600, 108_000);
    expect(windows).toContainEqual(
      expect.objectContaining({ serviceDate: "2026-12-06", start: offset }),
    );
    expect(pragueCivilTime(gtfsServiceStart("2026-12-06") + 90_780)).toEqual({
      date: "2026-12-07",
      time: "01:13:00",
    });
  });

  it("rejects nonexistent spring times and distinguishes both autumn occurrences", () => {
    expect(() => pragueInstant("2026-03-29", "02:15")).toThrow("skipped");
    const earlier = pragueInstant("2026-10-25", "02:15", "earlier");
    const later = pragueInstant("2026-10-25", "02:15", "later");
    expect(later - earlier).toBe(3600);
    expect(pragueCivilTime(earlier)).toEqual(pragueCivilTime(later));
    expect(pragueCivilTime(gtfsServiceStart("2026-03-29"))).toEqual({
      date: "2026-03-28",
      time: "23:00:00",
    });
    expect(pragueCivilTime(gtfsServiceStart("2026-10-25"))).toEqual({
      date: "2026-10-25",
      time: "01:00:00",
    });
    expect(
      gtfsServiceStart("2026-03-30") - gtfsServiceStart("2026-03-29"),
    ).toBe(86400);
  });
});

type Call = [
  stop: string,
  seconds: number,
  pickup?: CallPermission,
  dropOff?: CallPermission,
];

function schedule(
  id: string,
  mode: NetworkMode,
  stops: readonly Call[],
  serviceDate: ServiceDate = "2026-12-06",
): ScheduledTrip {
  const route: NetworkRoute = {
    id: routeId(id),
    externalId: id,
    provenance,
    lineCode: id,
    mode,
    agencyId: "agency:pid:99",
  };
  const stopTimes = stops.map(
    (
      [stop, seconds, pickup = "regular", dropOff = "regular"],
      sequence,
    ): NetworkStopTime => ({
      id: `call:pid:${id}-${sequence}`,
      externalId: String(sequence),
      provenance,
      tripId: tripId(id),
      stopId: stopId(stop),
      sequence,
      arrival: seconds / 60,
      departure: seconds / 60,
      arrivalSeconds: seconds,
      departureSeconds: seconds,
      pickup,
      dropOff,
    }),
  );
  return {
    route,
    anchor: gtfsServiceStart(serviceDate),
    trip: {
      id: tripId(id),
      externalId: id,
      provenance,
      routeId: route.id,
      calendarId: "calendar:pid:svc",
      serviceDate,
      stopTimes,
    },
  };
}

const stopSet = (...ids: string[]) => new Set(ids.map(stopId));
const transfer = (
  policy: NetworkTransfer["policy"],
  extra: Partial<NetworkTransfer> = {},
): NetworkTransfer => ({
  id: "transfer:pid:test",
  externalId: "test",
  provenance,
  policy,
  fromStopId: stopId("TR"),
  toStopId: stopId("BU"),
  ...extra,
});

function probe(
  timetable: readonly ScheduledTrip[],
  from: string,
  to: string,
  rules: readonly NetworkTransfer[] = [],
  requireModeChange = false,
  offset = 0,
) {
  const { normalized } = fixture();
  const start = gtfsServiceStart("2026-12-06") + offset;
  const passengers = new Set([...normalized.byPlace.values()].flat());
  return searchPidProbe(
    { start, end: start + 3600, timetable },
    stopSet(from),
    stopSet(to),
    passengers,
    createTransferIndex(normalized, rules),
    { maxTransfers: 1, requireModeChange },
  );
}

describe("PID readiness routing", () => {
  it("rejects forbidden pickup, forbidden drop-off and conditional calls", () => {
    const blockedPickup = schedule("pickup", "rail", [
      ["A1", 0, "none"],
      ["RAIL", 500],
    ]);
    const blockedDropOff = schedule("dropOff", "rail", [
      ["A1", 0],
      ["RAIL", 500, "regular", "none"],
    ]);
    const needsPhone = schedule("phone", "rail", [
      ["A1", 0, "phone"],
      ["RAIL", 500],
    ]);
    expect(
      probe([blockedPickup, blockedDropOff, needsPhone], "A1", "RAIL"),
    ).toBeUndefined();
  });

  it("keeps a railway pass-through in the timed path while blocking it as an endpoint", () => {
    const train = schedule("rail", "rail", [
      ["A1", 30],
      ["TPASS", 200, "none", "none"],
      ["RAIL", 500],
    ]);
    const result = probe([train], "A1", "RAIL");
    expect(result?.legs[0].trip.stopTimes.map(({ stopId }) => stopId)).toEqual([
      stopId("A1"),
      stopId("TPASS"),
      stopId("RAIL"),
    ]);
    expect(probe([train], "TPASS", "RAIL")).toBeUndefined();
    expect(probe([train], "A1", "TPASS")).toBeUndefined();
  });

  it("routes an elapsed after-midnight departure on the previous GTFS service day", () => {
    const night = schedule("night", "bus", [
      ["A1", 90780],
      ["BUS2", 91100],
    ]);
    const result = probe([night], "A1", "BUS2", [], false, 88200);
    expect(result?.legs[0].trip.serviceDate).toBe("2026-12-06");
    expect(pragueCivilTime(result!.legs[0].departure)).toEqual({
      date: "2026-12-07",
      time: "01:13:00",
    });
    expect(probe([night], "A1", "BUS2", [], false, 91800)).toBeUndefined();
  });

  it("allows same-stop transfers with a minimum and same-pole aliases without inventing walking", () => {
    const incoming = schedule("a", "tram", [
      ["RAIL", 0],
      ["A1", 300],
    ]);
    const tooSoon = schedule("b", "bus", [
      ["A1", 350],
      ["BUS2", 490],
    ]);
    const later = schedule("c", "bus", [
      ["A1", 420],
      ["BUS2", 600],
    ]);
    const tariff = schedule("d", "bus", [
      ["A1P", 420],
      ["BUS2", 600],
    ]);
    expect(
      probe([incoming, tooSoon, later], "RAIL", "BUS2")?.transfer?.kind,
    ).toBe("same-stop");
    expect(probe([incoming, tooSoon], "RAIL", "BUS2")).toBeUndefined();
    expect(probe([incoming, tariff], "RAIL", "BUS2")?.transfer?.kind).toBe(
      "same-pole",
    );
    const anotherPlatform = schedule("z", "bus", [
      ["A2", 700],
      ["BUS2", 900],
    ]);
    expect(probe([incoming, anotherPlatform], "RAIL", "BUS2")).toBeUndefined();
  });

  it("uses explicit cross-mode links, enforces minimums and preserves guaranteed wait metadata", () => {
    const incoming = schedule("a", "tram", [
      ["A1", 0],
      ["TR", 300],
    ]);
    const outgoing = schedule("b", "bus", [
      ["BU", 430],
      ["BUS2", 620],
    ]);
    const minimum = transfer("minimum", { minimumSeconds: 130 });
    expect(probe([incoming, outgoing], "A1", "BUS2", [], true)).toBeUndefined();
    expect(
      probe([incoming, outgoing], "A1", "BUS2", [minimum], true)?.legs.map(
        ({ route }) => route.mode,
      ),
    ).toEqual(["tram", "bus"]);
    expect(
      probe([incoming, outgoing], "A1", "BUS2", [
        { ...minimum, minimumSeconds: 131 },
      ]),
    ).toBeUndefined();
    expect(
      probe([incoming, outgoing], "A1", "BUS2", [
        minimum,
        transfer("prohibited"),
      ]),
    ).toBeUndefined();
    const guarantee = transfer("timed", {
      fromTripId: tripId("a"),
      toTripId: tripId("b"),
      maximumWaitSeconds: 600,
    });
    expect(
      probe([incoming, outgoing], "A1", "BUS2", [guarantee])?.transfer?.rule,
    ).toEqual(guarantee);
    const leftAlready = schedule("b", "bus", [
      ["BU", 290],
      ["BUS2", 620],
    ]);
    expect(
      probe([incoming, leftAlready], "A1", "BUS2", [guarantee]),
    ).toBeUndefined();
  });
});

describe("stable PID identities and dated stop versions", () => {
  it("preserves an ID through a rename, move and changed pole inventory", () => {
    const { catalog } = fixture();
    const [place, ...others] = catalog.places;
    const baseline = assignPlaceIds(catalog);
    const previous = baseline.catalog.places[0];
    const renamed = {
      ...place,
      name: "Nový Můstek",
      uniqueName: "Nový Můstek",
      lat: place.lat + 0.01,
      poles: [
        ...place.poles.slice(1).reverse(),
        { ...place.poles[0], id: "1072/9" },
      ],
    };
    const next = assignPlaceIds(
      { ...catalog, places: [...others.reverse(), renamed] },
      baseline.identities,
    );
    expect(next.catalog.places.at(-1)?.id).toBe(previous.id);
    expect(next.changes.renamed).toEqual([
      { id: previous.id, from: "Můstek", to: "Nový Můstek" },
    ]);
    expect(next.catalog.places.at(-1)?.poles[0].id).toBe(renamed.poles[0].id);
  });

  it("restores a temporarily missing place and retires ambiguous merge or split predecessors", () => {
    const { catalog } = fixture();
    const [place, neighbor] = catalog.places;
    const isolated = { ...catalog, places: [place, neighbor] };
    const first = assignPlaceIds(isolated);
    const absent = assignPlaceIds(
      { ...isolated, places: [neighbor] },
      first.identities,
    );
    const returnDay = assignPlaceIds(isolated, absent.identities);
    expect(returnDay.catalog.places[0].id).toBe(first.catalog.places[0].id);
    const merged = assignPlaceIds(
      {
        ...catalog,
        places: [{ ...place, poles: [...place.poles, ...neighbor.poles] }],
      },
      returnDay.identities,
    );
    expect(merged.changes.conflicts).toHaveLength(1);
    expect(merged.identities.filter(({ retired }) => retired)).toHaveLength(2);
    const split = assignPlaceIds(isolated, merged.identities);
    expect(split.changes.conflicts).toHaveLength(2);
    expect(split.catalog.places[0].id).not.toBe(first.catalog.places[0].id);
  });

  it("bounds dated stop variants by service date and fails closed for moves without current evidence", () => {
    const { catalog, records } = fixture();
    const [place] = catalog.places;
    const pole = {
      ...place.poles[0],
      gtfsIds: ["A1", "A1P", "A1_261210", "A1_261220"],
    };
    const catalogWithVersions = {
      ...catalog,
      places: [
        { ...place, poles: [pole, ...place.poles.slice(1)] },
        ...catalog.places.slice(1),
      ],
    };
    const dated = evidence("A1_261210");
    const moved = evidence("A1_261220", { latitude: 50.11 });
    const dates = buildStopValidity(
      reconcileStops(catalogWithVersions, [...records, dated, moved], []),
    );
    expect(datedStopStart("A1_261210")).toBe("2026-12-10");
    expect(() => datedStopStart("A1_261332")).toThrow("Invalid effective date");
    expect(dates(stopId("A1"), "2026-12-09")).toBe(true);
    expect(dates(stopId("A1"), "2026-12-10")).toBe(false);
    expect(dates(stopId("A1P"), "2026-12-10")).toBe(true);
    expect(dates(dated.stop.id, "2026-12-09")).toBe(false);
    expect(dates(dated.stop.id, "2026-12-10")).toBe(true);
    expect(dates(dated.stop.id, "2026-12-20")).toBe(false);
    expect(dates(moved.stop.id, "2026-12-20")).toBe(false);
  });
});

describe("directed walking evidence and multi-leg passenger ranking", () => {
  it("follows a published directional station path and rejects same-place shortcuts or stale street evidence", () => {
    const { normalized } = fixture();
    const paths = [
      {
        id: "paid-passage",
        from: stopId("A1"),
        to: stopId("B1"),
        mode: 1,
        seconds: 180,
        bidirectional: false,
      },
    ];
    const street = [
      {
        from: "TR",
        to: "BU",
        start: [14.43, 50.08],
        end: [14.43, 50.08],
        distanceMetres: 80,
        snapMetres: [1, 1],
        source: "https://routing.openstreetmap.de/routed-foot/example",
        checkedAt: "2026-12-06",
        validThrough: "2026-12-08",
      },
    ] as const;
    const links = buildWalkingLinks(normalized, paths, street, "2026-12-06");
    expect(links.get(stopId("A1"))?.get(stopId("B1"))).toMatchObject({
      seconds: 240,
      confidence: "published",
      accessibility: "unknown",
    });
    expect(links.get(stopId("B1"))?.has(stopId("A1"))).toBeFalsy();
    expect(links.get(stopId("A1"))?.has(stopId("A2"))).toBeFalsy();
    expect(links.get(stopId("TR"))?.get(stopId("BU"))).toMatchObject({
      confidence: "estimated",
      kinds: ["verified-pedestrian-route"],
    });
    expect(
      buildWalkingLinks(normalized, paths, street, "2026-12-09").has(
        stopId("TR"),
      ),
    ).toBe(false);
  });

  it("allows four scheduled legs, disallows rail and impossible walks, and prefers a nearly as fast direct service", () => {
    const { normalized } = fixture();
    const anchor = gtfsServiceStart("2026-12-06");
    const walking = buildWalkingLinks(
      normalized,
      [
        {
          id: "passage",
          from: stopId("A1"),
          to: stopId("B1"),
          mode: 1,
          seconds: 180,
          bidirectional: false,
        },
      ],
      [],
      "2026-12-06",
    );
    const index = createTransferIndex(normalized, [], walking);
    const lines = [
      schedule("first", "metro", [
        ["RAIL", 0],
        ["A1", 200],
      ]),
      schedule("short", "bus", [
        ["B1", 439],
        ["TR", 530],
      ]),
      schedule("second", "bus", [
        ["B1", 440],
        ["TR", 550],
      ]),
      schedule("third", "tram", [
        ["TR", 680],
        ["BU", 760],
      ]),
      schedule("last", "bus", [
        ["BU", 880],
        ["BUS2", 1000],
      ]),
      schedule("hidden-rail", "rail", [
        ["RAIL", 0],
        ["BUS2", 240],
      ]),
    ];
    const search = (timetable: ScheduledTrip[], maxTransfers: 0 | 1 | 2 | 3) =>
      searchPassengerTimetable(
        { start: anchor, end: anchor + 3600, timetable },
        normalized,
        index,
        [stopId("RAIL")],
        [stopId("BUS2")],
        () => true,
        { maxTransfers },
      );
    expect(search(lines, 2)).toBeUndefined();
    const journey = search(lines, 3);
    expect(journey?.legs.map(({ route }) => route.lineCode)).toEqual([
      "first",
      "second",
      "third",
      "last",
    ]);
    expect(journey?.transfers[0].walk?.seconds).toBe(240);
    const direct = schedule("direct", "bus", [
      ["RAIL", 30],
      ["BUS2", 1050],
    ]);
    expect(
      search([...lines, direct], 3)?.legs.map(({ route }) => route.lineCode),
    ).toEqual(["direct"]);
  });
});
