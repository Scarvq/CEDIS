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
import {
  aggregateWalkingAccessibility,
  buildWalkingLinks,
} from "../src/gtfs/pid/walking";
import { searchPassengerTimetable } from "../src/gtfs/pid/passenger-routing";

import {
  createPidPreviewRouter,
  createPidVersionTimeline,
  type PreviewVersion,
} from "../src/gtfs/pid/preview-routing";
import { auditPidWalkingCoverage } from "../src/gtfs/pid/walking-coverage";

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

describe("pinned PID service and civil catalog versions", () => {
  const boundary = "2026-12-07";
  const older = "2026-12-06";
  const placeId = (id: string) =>
    ("stop-group:pid:test:" + id) as StopGroup["id"];
  function version(
    day: ServiceDate,
    records: { id: string; name: string; lat?: number }[],
    trips: ScheduledTrip[],
  ): PreviewVersion {
    const rows = records.map(({ id, name, lat }) => ({
      ...published(name, Number(id), [[id]], { latitude: lat }),
      stops: [
        {
          id: id + "/1",
          platform: "M1",
          lat: lat ?? 50.08,
          lon: 14.43,
          gtfsIds: [id],
          lines: [{ name: "1", type: "tram" }],
        },
      ],
    }));
    const archive = parsePidStopCatalog(
      {
        dataFormatVersion: "3",
        generatedAt: source.publishedAt,
        stopGroups: rows,
      },
      source,
    );
    const catalog = {
      ...archive,
      places: archive.places.map((place) => ({
        ...place,
        id: placeId(String(place.node)),
      })),
    };
    const network = reconcileStops(
      catalog,
      records.map(({ id, name, lat }) =>
        evidence(id, { name, latitude: lat ?? 50.08, modes: ["tram"] }),
      ),
      [],
    );
    return {
      id: day,
      coverage: { start: day, end: day },
      pathways: [],
      provider: {
        getPassengerNormalization: () => network,
        getRoutes: async () => trips.map(({ route }) => route),
        getTransferRules: async () => [],
        isPassengerCallAvailable: (id, when) =>
          when === day && network.matches.has(id),
        getMaximumServiceSecond: () => 88_000,
        getTripsInServiceWindow: async (serviceDate, start, end) =>
          trips
            .filter(
              ({ trip }) =>
                trip.serviceDate === serviceDate &&
                trip.stopTimes.some(
                  ({ departureSeconds }) =>
                    departureSeconds !== null &&
                    departureSeconds >= start &&
                    departureSeconds <= end,
                ),
            )
            .map(({ trip }) => ({ ...trip, stopTimes: [...trip.stopTimes] })),
        resolveStop: (id) => resolvePassengerStops(network, id),
      },
    };
  }
  const a = { id: "101", name: "Start" };
  const b = { id: "102", name: "Původní název" };
  const c = { id: "103", name: "Konec" };
  it("returns five distinct chronological departures and resumes after the last result", async () => {
    const trips = Array.from({ length: 7 }, (_, index) =>
      schedule(
        "batch-" + index,
        "tram",
        [
          ["101", 32400 + index * 480],
          ["103", 32700 + index * 480],
        ],
        older,
      ),
    );
    const router = await createPidPreviewRouter([
      version(older, [a, b, c], trips),
    ]);
    const query = {
      from: placeId("101"),
      to: placeId("103"),
      civilDate: older,
      time: "09:00",
      horizonMinutes: 120,
      maxTransfers: 0,
    } as const;
    const batch = await router.searchBatch(query);
    expect(batch.map((row) => row.legs[0].trip.id)).toEqual(
      trips.slice(0, 5).map((row) => row.trip.id),
    );
    const later = await router.searchBatch({
      ...query,
      startEpoch: batch[4].legs[0].departure + 1,
    });
    expect(later.map((row) => row.legs[0].trip.id)).toEqual(
      trips.slice(5).map((row) => row.trip.id),
    );
  });

  it("retains a valid three-transfer itinerary through the backward timetable check", async () => {
    const d = { id: "104", name: "Druhá změna" };
    const e = { id: "105", name: "Třetí změna" };
    const trips = [a, b, d, e].map((stop, index) =>
      schedule(
        "leg-" + index,
        "tram",
        [
          [stop.id, 32400 + index * 600],
          [[b, d, e, c][index].id, 32700 + index * 600],
        ],
        older,
      ),
    );
    const router = await createPidPreviewRouter([
      version(older, [a, b, c, d, e], trips),
    ]);
    const query = {
      from: placeId("101"),
      to: placeId("103"),
      civilDate: older,
      time: "09:00",
      horizonMinutes: 120,
      maxTransfers: 3,
    } as const;
    expect(
      (await router.search(query))?.legs.map((leg) => leg.trip.id),
    ).toEqual(trips.map((row) => row.trip.id));
    expect(await router.search({ ...query, maxTransfers: 2 })).toBeUndefined();
  });

  it("keeps next-day and third-day departures inside a rolling 72-hour boundary", async () => {
    const days = [
      "2026-12-06",
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
    ] as ServiceDate[];
    for (const target of ["2026-12-08", "2026-12-09"] as ServiceDate[]) {
      const router = await createPidPreviewRouter(
        days.map((day) =>
          version(
            day,
            [a, b, c],
            day === target
              ? [
                  schedule(
                    "future",
                    "tram",
                    [
                      ["101", 34200],
                      ["103", 34800],
                    ],
                    day,
                  ),
                ]
              : [],
          ),
        ),
      );
      const result = await router.search({
        from: placeId("101"),
        to: placeId("103"),
        civilDate: "2026-12-07",
        time: "09:00",
        horizonMinutes: 4320,
        maxTransfers: 0,
      });
      expect(result?.legs[0].departure).toBe(pragueInstant(target, "09:30"));
      expect(
        await router.search({
          from: placeId("101"),
          to: placeId("103"),
          civilDate: "2026-12-07",
          time: "09:00",
          horizonMinutes: 4320,
          boardingEndEpoch: pragueInstant("2026-12-07", "11:00"),
          maxTransfers: 0,
        }),
      ).toBeUndefined();
    }
  });
  const late = schedule(
    "overnight",
    "tram",
    [
      ["101", 86160],
      ["102", 86580],
      ["103", 87000],
    ],
    older,
  );
  const local = schedule(
    "evening",
    "tram",
    [
      ["101", 81900],
      ["103", 82800],
    ],
    older,
  );
  const morning = schedule(
    "morning",
    "tram",
    [
      ["102", 32800],
      ["103", 33400],
    ],
    boundary,
  );
  const next = { ...b, name: "Nový název" };

  it("uses the older and newer timetable before and after the civil publication boundary", async () => {
    const versions = [
      version(older, [a, b, c], [late, local]),
      version(boundary, [a, next, c], [morning]),
    ];
    const timeline = createPidVersionTimeline(versions);
    expect(timeline.at(pragueInstant(older, "23:59"))?.id).toBe(older);
    expect(timeline.at(pragueInstant(boundary, "00:01"))?.id).toBe(boundary);
    const router = await createPidPreviewRouter(versions);
    const before = await router.search({
      from: placeId("101"),
      to: placeId("103"),
      civilDate: older,
      time: "22:40",
      horizonMinutes: 40,
      maxTransfers: 0,
    });
    expect(before?.legs[0]).toMatchObject({
      timetableSnapshotId: older,
      boarding: { snapshotId: older },
      alighting: { snapshotId: older },
    });
    const after = await router.search({
      from: placeId("102"),
      to: placeId("103"),
      civilDate: boundary,
      time: "09:00",
      horizonMinutes: 40,
      maxTransfers: 0,
    });
    expect(after?.legs[0]).toMatchObject({
      timetableSnapshotId: boundary,
      boarding: { name: "Nový název", snapshotId: boundary },
    });
  });

  it("preserves old timetable times while resolving a stable rename and a cross-version transfer", async () => {
    const onward = schedule(
      "following",
      "tram",
      [
        ["102", 480],
        ["103", 600],
      ],
      boundary,
    );
    const versions = [
      version(older, [a, b, c], [late]),
      version(boundary, [a, next, c], [onward]),
    ];
    const router = await createPidPreviewRouter(versions);
    const through = await router.search({
      from: placeId("101"),
      to: placeId("103"),
      civilDate: older,
      time: "23:50",
      horizonMinutes: 40,
      maxTransfers: 0,
    });
    expect(through?.legs[0]).toMatchObject({
      timetableSnapshotId: older,
      boarding: { snapshotId: older },
      alighting: { snapshotId: boundary },
    });
    expect(through?.legs[0].calls[1].location).toMatchObject({
      name: "Nový název",
      snapshotId: boundary,
      pole: "102/1",
    });
    const throughStart = await router.search({
      from: placeId("102"),
      to: placeId("103"),
      civilDate: boundary,
      time: "00:01",
      horizonMinutes: 20,
      maxTransfers: 0,
    });
    expect(throughStart?.legs[0].boarding.name).toBe("Nový název");
    const cross = await createPidPreviewRouter([
      version(
        older,
        [a, b, c],
        [
          schedule(
            "incoming",
            "tram",
            [
              ["101", 86160],
              ["102", 86340],
            ],
            older,
          ),
        ],
      ),
      version(boundary, [a, next, c], [onward]),
    ]);
    const result = await cross.search({
      from: placeId("101"),
      to: placeId("103"),
      civilDate: older,
      time: "23:50",
      horizonMinutes: 40,
      maxTransfers: 1,
    });
    expect(
      result?.legs.map(({ timetableSnapshotId }) => timetableSnapshotId),
    ).toEqual([older, boundary]);
    expect(result?.transfers[0]).toMatchObject({
      kind: "same-stop",
      minimumSeconds: 120,
    });
  });

  it("rejects a transfer that sends the passenger back through their origin", async () => {
    const nextStop = { id: "104", name: "Konečná" };
    const router = await createPidPreviewRouter([
      version(
        boundary,
        [a, b, c, nextStop],
        [
          schedule(
            "outbound",
            "bus",
            [
              ["101", 32760],
              ["102", 33000],
            ],
            boundary,
          ),
          schedule(
            "return",
            "tram",
            [
              ["102", 33200],
              ["101", 33400],
              ["104", 33600],
            ],
            boundary,
          ),
        ],
      ),
    ]);
    expect(
      await router.search({
        from: placeId("101"),
        to: placeId("104"),
        civilDate: boundary,
        time: "09:00",
        horizonMinutes: 45,
        maxTransfers: 1,
        legModes: ["bus", "tram"],
      }),
    ).toBeUndefined();
  });

  it("labels driver coordination and keeps phone-booked and prohibited endpoints out", async () => {
    const trip = (
      id: string,
      pickup: CallPermission,
      dropOff: CallPermission,
    ) =>
      schedule(
        id,
        "bus",
        [
          ["101", 32760, pickup],
          ["103", 33000, "regular", dropOff],
        ],
        boundary,
      );
    const query = {
      from: placeId("101"),
      to: placeId("103"),
      civilDate: boundary,
      time: "09:00",
      horizonMinutes: 30,
      maxTransfers: 0,
    } as const;
    for (const [pickup, dropOff] of [
      ["phone", "regular"],
      ["regular", "none"],
    ] as const) {
      const router = await createPidPreviewRouter([
        version(boundary, [a, b, c], [trip("blocked", pickup, dropOff)]),
      ]);
      expect(await router.search(query)).toBeUndefined();
    }
    const router = await createPidPreviewRouter([
      version(
        boundary,
        [a, b, c],
        [trip("request", "coordinate", "coordinate")],
      ),
    ]);
    expect(await router.search(query)).toMatchObject({
      legs: [{ requestStop: { boarding: true, alighting: true } }],
    });
  });

  it("retains a single catalogue across ordinary midnight when its coverage includes both dates", async () => {
    const old = version(older, [a, b, c], [late]);
    const extended: PreviewVersion = {
      ...old,
      coverage: { start: older, end: boundary },
      provider: {
        ...old.provider,
        isPassengerCallAvailable: (id) =>
          old.provider.isPassengerCallAvailable(id, older),
      },
    };
    const result = await (
      await createPidPreviewRouter([extended])
    ).search({
      from: placeId("101"),
      to: placeId("103"),
      civilDate: older,
      time: "23:50",
      horizonMinutes: 40,
      maxTransfers: 0,
    });
    expect(result?.legs[0]).toMatchObject({
      boarding: { snapshotId: older },
      alighting: { snapshotId: older },
    });
  });

  it("withholds relocations and removed stops from old continuations but admits new temporary service", async () => {
    const temporary = { id: "104", name: "Náhradní zastávka" };
    const newService = schedule(
      "temporary",
      "tram",
      [
        ["104", 32800],
        ["103", 33400],
      ],
      boundary,
    );
    for (const changed of [{ ...next, lat: 50.09 }, undefined]) {
      const current = [a, c, temporary, ...(changed ? [changed] : [])];
      const router = await createPidPreviewRouter([
        version(older, [a, b, c], [late]),
        version(boundary, current, [newService]),
      ]);
      expect(
        await router.search({
          from: placeId("101"),
          to: placeId("103"),
          civilDate: older,
          time: "23:50",
          horizonMinutes: 40,
          maxTransfers: 0,
        }),
      ).toBeUndefined();
      expect(
        await router.search({
          from: placeId("104"),
          to: placeId("103"),
          civilDate: boundary,
          time: "09:00",
          horizonMinutes: 40,
          maxTransfers: 0,
        }),
      ).toMatchObject({ legs: [{ boarding: { name: "Náhradní zastávka" } }] });
    }
  });
});

describe("PID walking coverage and accessibility", () => {
  it("reports stairs as inaccessible and requires full authoritative coverage to mark a path supported", () => {
    const { normalized } = fixture();
    const routes = buildWalkingLinks(
      normalized,
      [
        {
          id: "stairs",
          from: stopId("A1"),
          to: stopId("B1"),
          mode: 2,
          bidirectional: false,
          stairs: 25,
          lengthMetres: 20,
        },
      ],
      [],
      "2026-12-06",
    );
    expect(routes.get(stopId("A1"))?.get(stopId("B1"))).toMatchObject({
      accessibility: "inaccessible",
      distanceMetres: 20,
      distanceBasis: "routed-or-published",
    });
    expect(aggregateWalkingAccessibility(["supported", "unknown"])).toBe(
      "unknown",
    );
    expect(
      aggregateWalkingAccessibility(["supported", "inaccessible", "unknown"]),
    ).toBe("inaccessible");
    expect(aggregateWalkingAccessibility(["supported", "supported"])).toBe(
      "supported",
    );
    expect(auditPidWalkingCoverage(normalized, routes, [])).toMatchObject({
      edges: 2,
      inaccessibleEdges: 2,
      supportedEdges: 0,
      conservativeGeographicFallbackStops: 0,
    });
  });

  it("rejects a routed-looking shortcut between unrelated published nodes", () => {
    const { normalized } = fixture();
    const links = buildWalkingLinks(
      normalized,
      [],
      [
        {
          from: "A1",
          to: "TR",
          start: [14.43, 50.08],
          end: [14.43, 50.08],
          distanceMetres: 25,
          snapMetres: [1, 1],
          source: "https://routing.openstreetmap.de/routed-foot/example",
          checkedAt: "2026-12-06",
          validThrough: "2026-12-06",
        },
      ],
      "2026-12-06",
    );
    expect(links.size).toBe(0);
  });
});
