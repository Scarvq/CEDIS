/** @vitest-environment node */
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importGtfsSnapshot, type GtfsAdapter } from "../src/gtfs/importer";
import { activateSnapshot } from "../src/gtfs/snapshots";
import { StaticNetworkProvider } from "../src/gtfs/static-provider";
import { ProviderRegistry } from "../src/providers/registry";
import { pidGtfsAdapter } from "../src/gtfs/pid/gtfs-adapter";
import { parsePidStopCatalog } from "../src/gtfs/pid/catalog";
import { PidPassengerProvider } from "../src/gtfs/pid/PidPassengerProvider";
import { preparePidProbe, routePidProbe } from "../src/gtfs/pid/routing-probe";
import { createTransferIndex } from "../src/gtfs/pid/transfers";
import { PidStaticProvider } from "../src/gtfs/pid/PidStaticProvider";

import {
  activatePidPassengerPair,
  getPidPassengerHealth,
  openPidPassengerPair,
  openPidVersionSet,
  qualifyPidPair,
  rollbackPidPassengerPair,
} from "../src/gtfs/pid/passenger-snapshots";

import { getPidBetaCapability } from "../src/gtfs/pid/preview-capability";

const fixture = new URL("./fixtures/gtfs/", import.meta.url);
const retrieval = {
  retrievedAt: "2026-03-29T00:00:00Z",
  sha256: "fixture",
  archiveBytes: 0,
};
const archive1 = "20260329T000000000Z-000000000001";
const archive2 = "20260329T000000000Z-000000000002";
const genericAdapter: GtfsAdapter = {
  identity: {
    ...pidGtfsAdapter.identity,
    providerId: "idsok",
    regionName: "Fixture network",
  },
};
let root: string;
let tables: Record<string, string>;
let pid: PidStaticProvider;

// Store the fixture CSV files in a ZIP. Production reads both stored and deflated entries.
function zipFiles(files: Record<string, string>) {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  let centralSize = 0;
  for (const [filename, csv] of Object.entries(files)) {
    const name = Buffer.from(filename);
    const data = Buffer.from(csv);
    const checksum = crc32(data);
    const entry = Buffer.alloc(30);
    entry.writeUInt32LE(0x04034b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt32LE(checksum, 14);
    entry.writeUInt32LE(data.length, 18);
    entry.writeUInt32LE(data.length, 22);
    entry.writeUInt16LE(name.length, 26);
    local.push(entry, name, data);
    const index = Buffer.alloc(46);
    index.writeUInt32LE(0x02014b50, 0);
    index.writeUInt16LE(20, 6);
    index.writeUInt32LE(checksum, 16);
    index.writeUInt32LE(data.length, 20);
    index.writeUInt32LE(data.length, 24);
    index.writeUInt16LE(name.length, 28);
    index.writeUInt32LE(offset, 42);
    central.push(index, name);
    offset += entry.length + name.length + data.length;
    centralSize += index.length + name.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

async function ingest(
  name: string,
  files = tables,
  adapter: GtfsAdapter = pidGtfsAdapter,
) {
  const zip = join(root, name + ".zip");
  const destination = join(root, "snapshots", name);
  await writeFile(zip, zipFiles(files));
  return importGtfsSnapshot(zip, destination, adapter, retrieval);
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "cedis-gtfs-tests-"));
  const names = await readdir(fixture);
  tables = Object.fromEntries(
    await Promise.all(
      names.map(async (name) => [
        name,
        await readFile(new URL(name, fixture), "utf8"),
      ]),
    ),
  );
  await ingest(archive1);
  pid = new PidStaticProvider(join(root, "snapshots", archive1));
});

afterAll(async () => {
  if (pid?.isEnabled()) pid.close();
  if (root) await rm(root, { recursive: true, force: true });
});

describe("GTFS snapshot and provider", () => {
  it("uses namespaced canonical IDs while keeping original IDs and real provenance", async () => {
    const provider = new StaticNetworkProvider(
      join(root, "snapshots", archive1),
    );
    try {
      expect(await provider.getRouteById("route:pid:M")).toMatchObject({
        externalId: "M",
        agencyId: "agency:pid:",
        mode: "metro",
        lineCode: "A",
        provenance: { kind: "real", sourceId: "source:pid" },
      });
      const [trip] = await provider.getTripsByRouteId(
        "route:pid:M",
        "2026-03-29",
      );
      expect(trip).toMatchObject({
        id: "trip:pid:run%3A1",
        calendarId: "calendar:pid:WK",
        externalId: "run:1",
        direction: "forward",
      });
      expect(trip.stopTimes[0].tripId).toBe(trip.id);
      expect(await provider.getStopById("stop:idsok:P1")).toBeUndefined();
      expect(await provider.getAgencies()).toMatchObject([
        { timeZone: "Europe/Prague", name: "Fixture Transport" },
      ]);
      expect(provider.getSourceInfo()).toMatchObject({
        kind: "real",
        licensing: expect.stringContaining("CC BY"),
      });
    } finally {
      provider.close();
    }
  });

  it("keeps precise after-midnight calls on the Prague service date with exception overrides", async () => {
    expect(await pid.getTrips("2026-03-23")).toHaveLength(3);
    expect(await pid.getTrips("2026-03-30")).toEqual([]);
    const [trip] = await pid.getTripsByRouteId("route:pid:M", "2026-03-29");
    expect(trip.serviceDate).toBe("2026-03-29");
    expect(trip.stopTimes[0]).toMatchObject({
      arrival: 1513,
      arrivalSeconds: 90780,
      departureSeconds: 90820,
      pickup: "regular",
      dropOff: "none",
    });
    expect(trip.stopTimes[0].departure).toBeCloseTo(1513 + 40 / 60);
    expect(trip.stopTimes[1]).toMatchObject({
      pickup: "none",
      dropOff: "none",
    });
    expect(
      await pid.getDeparturesFromStop("stop:pid:P1", "2026-03-29", 1500, 1),
    ).toMatchObject([
      {
        routeId: "route:pid:M",
        departureSeconds: 90820,
        serviceDate: "2026-03-29",
      },
    ]);
    expect(
      await pid.getDeparturesFromStop("stop:pid:P1", "2026-03-29", 1514, 1),
    ).toEqual([]);
    expect(await pid.getServiceCalendar("calendar:pid:WK")).toMatchObject({
      weekly: { weekdays: [1] },
      exceptions: [
        { date: "2026-03-29", runs: true },
        { date: "2026-03-30", runs: false },
      ],
    });
    expect(pid.manifest.serviceRange).toEqual({
      start: "2026-03-23",
      end: "2026-03-29",
    });
    await expect(pid.getTrips("2026-02-29")).rejects.toThrow(
      "valid service date",
    );
  });

  it("applies calendar exceptions to previous-service-day time windows", async () => {
    const march29 = await pid.getTripsInServiceWindow(
      "2026-03-29",
      90_000,
      91_800,
      ["metro"],
    );
    expect(march29).toHaveLength(1);
    expect(march29[0].stopTimes[0].departureSeconds).toBe(90820);
    expect(
      await pid.getTripsInServiceWindow("2026-03-30", 90_000, 91_800, [
        "metro",
      ]),
    ).toEqual([]);
    expect(
      await pid.getTripsInServiceWindow("2026-03-29", 90_000, 91_800, ["rail"]),
    ).toEqual([]);
  });

  it("sorts shape points and maps precise walking and timed transfer rules", async () => {
    const geometry = await pid.getTripGeometry("trip:pid:run%3A1");
    expect(geometry).toMatchObject({
      id: "shape:pid:S1",
      type: "LineString",
      coordinates: [
        [14.436, 50.083],
        [14.443, 50.074],
        [14.442, 50.076],
      ],
      distances: [0, 2, 3],
    });
    expect(await pid.getShape("shape:pid:S1")).toEqual(geometry);
    expect(await pid.getRouteGeometry("route:pid:M")).toEqual([geometry]);
    expect(await pid.getTransferRules()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          policy: "timed",
          fromTripId: "trip:pid:run%3A1",
          toTripId: "trip:pid:run2",
          maximumWaitSeconds: 300,
        }),
        expect.objectContaining({
          policy: "minimum",
          fromStopId: "stop:pid:P1",
          toStopId: "stop:pid:P2",
          minimumSeconds: 119,
        }),
      ]),
    );
  });

  it("accepts exception-only GTFS without shape, transfer or PID extension tables", async () => {
    const files = { ...tables };
    for (const file of [
      "shapes.txt",
      "calendar.txt",
      "transfers.txt",
      "route_sub_agencies.txt",
    ])
      delete files[file];
    files["trips.txt"] = files["trips.txt"].replace("run:1,S1", "run:1,");
    const result = await ingest("generic", files, genericAdapter);
    const other = new StaticNetworkProvider(join(root, "snapshots", "generic"));
    try {
      expect(result.counts).toMatchObject({ shapes: 0, transfers: 0 });
      expect(result.serviceRange).toEqual({
        start: "2026-03-29",
        end: "2026-03-29",
      });
      expect(await other.getStopById("stop:idsok:P1")).toMatchObject({
        id: "stop:idsok:P1",
        externalId: "P1",
      });
      expect(await other.getStopById("stop:pid:P1")).toBeUndefined();
      expect(await other.getTripGeometry("trip:idsok:run%3A1")).toBeUndefined();
      expect(await other.getTrips("2026-03-29")).toHaveLength(3);
    } finally {
      other.close();
    }
  });

  it.each([
    [
      "missing required header",
      "routes.txt",
      (csv: string) => csv.replace("route_type", "type"),
      /routes.txt: missing column route_type/,
    ],
    [
      "invalid arrival",
      "stop_times.txt",
      (csv: string) => csv.replace("25:13:00", "25:61:00"),
      /stop_times.txt: line 2: arrival_time/,
    ],
    [
      "duplicate stop",
      "stops.txt",
      (csv: string) => csv + csv.split(/\r?\n/)[1] + "\n",
      /stops.txt: line .*UNIQUE/,
    ],
    [
      "dangling reference",
      "trips.txt",
      (csv: string) => csv.replace("M,WK", "missing,WK"),
      /Unresolved GTFS reference/,
    ],
    [
      "backwards schedule",
      "stop_times.txt",
      (csv: string) => csv.replaceAll("25:17:00", "25:00:00"),
      /trip times move backward/,
    ],
  ])(
    "rejects %s without publishing a partial snapshot",
    async (_label, file, transform, message) => {
      await expect(
        ingest("broken", { ...tables, [file]: transform(tables[file]) }),
      ).rejects.toThrow(message);
      await expect(
        stat(join(root, "snapshots", "broken")),
      ).rejects.toMatchObject({ code: "ENOENT" });
    },
  );

  it("atomically activates validated snapshots, retains the previous one, and supports rollback", async () => {
    await ingest(archive2);
    await activateSnapshot(root, archive1);
    await activateSnapshot(root, archive2);
    const pointer = join(root, "active.json");
    expect(JSON.parse(await readFile(pointer, "utf8"))).toEqual({
      current: archive2,
      previous: archive1,
    });
    await expect(
      activateSnapshot(root, "20260329T000000000Z-000000000003"),
    ).rejects.toMatchObject({ code: "ENOENT" });
    expect(JSON.parse(await readFile(pointer, "utf8"))).toEqual({
      current: archive2,
      previous: archive1,
    });
    await activateSnapshot(root, archive1);
    expect(JSON.parse(await readFile(pointer, "utf8"))).toEqual({
      current: archive1,
      previous: archive2,
    });
  });
});

describe("PID adapter", () => {
  it("uses station hierarchy and merges pole variants without merging distinct names or rail stops", async () => {
    const groups = await pid.getStopGroups();
    expect(groups).toHaveLength(4);
    expect(
      groups.find((group) => group.name === "Hlavní nádraží")?.stopIds,
    ).toEqual(["stop:pid:P1", "stop:pid:P2"]);
    const square = groups.filter((group) => group.name === "Náměstí, jih");
    expect(square.map((group) => group.stopIds)).toEqual(
      expect.arrayContaining([
        ["stop:pid:N1", "stop:pid:N1-V"],
        ["stop:pid:RAIL"],
      ]),
    );
    expect(await pid.getStopById("stop:pid:BOARD")).toMatchObject({
      kind: "boarding-area",
      parentId: "stop:pid:P1",
      latitude: null,
    });
    expect(
      (await pid.getStops()).map(({ externalId }) => externalId),
    ).not.toContain("HELPER");
    expect(await pid.getStopById("stop:pid:HELPER")).toMatchObject({
      groupId: undefined,
    });
  });

  it("preserves PID route flags, operator, tram operation and zone/platform metadata", async () => {
    expect(await pid.getRouteMetadata("route:pid:M")).toEqual({
      night: 1,
      regional: 0,
      substituteTransport: 0,
    });
    expect(await pid.getRouteOperators("route:pid:M")).toMatchObject([
      {
        id: "operator:pid:op01",
        licenceNumber: "190001",
        name: "Fixture Operator",
      },
    ]);
    expect(await pid.getTripMetadata("trip:pid:run%3A1")).toMatchObject({
      exceptional: 1,
      operatorId: "op01",
    });
    expect(await pid.getCallOperationType("trip:pid:run%3A1", 10)).toBe(7);
    expect(await pid.getStopMetadata("stop:pid:P1")).toEqual({
      nodeId: "10",
      poleId: "1",
      zoneRegionType: 1,
    });
    expect(await pid.getStopById("stop:pid:P1")).toMatchObject({
      platform: "1",
      fareZone: "P",
    });
  });

  it("keeps the production registry pointed at the Demo Region", () => {
    const registry = new ProviderRegistry();
    expect(registry.getProvider().getSourceInfo().kind).toBe("fictional");
    expect(() => registry.getProvider("pid")).toThrow();
    expect(pid.isFictional()).toBe(false);
  });
});

describe("PID passenger mode boundary", () => {
  it("isolates rail from the active provider while preserving it in the source snapshot", async () => {
    const files = {
      ...tables,
      "trips.txt": tables["trips.txt"].replace("run3,,", "run3,SR,"),
      "shapes.txt":
        tables["shapes.txt"] + "SR,50.076,14.445,1,0\nSR,50.084,14.436,2,1\n",
    };
    const name = "passenger-test";
    await ingest(name, files);
    const directory = join(root, "snapshots", name);
    const raw = new PidStaticProvider(directory);
    const source = {
      url: "https://data.pid.cz/stops/json/stops.json",
      retrievedAt: "2026-03-29T04:30:00Z",
      publishedAt: "2026-03-29T04:11:48",
      sha256: "",
      bytes: 0,
      license: "CC BY 4.0",
      publisher: "Fixture",
    };
    const data = (
      [
        ["Hlavní nádraží", 10, ["P1", "P2"], false],
        ["Náměstí, jih", 12, ["N1", "N1-V", "N2"], false],
        ["Nádraží", 14, ["RAIL"], true],
      ] as const
    ).map(([name, node, ids, isTrain]) => ({
      name,
      uniqueName: name,
      municipality: "Praha",
      districtCode: "AB",
      node,
      avgLat: 50.08,
      avgLon: 14.43,
      isTrain,
      stops: ids.map((id, i) => ({
        id: node + "/" + (i + 1),
        platform: "P" + (i + 1),
        gtfsIds: [id],
        lat: 50.08,
        lon: 14.43,
        lines: [],
      })),
    }));
    const catalog = parsePidStopCatalog(
      {
        dataFormatVersion: "3",
        generatedAt: source.publishedAt,
        stopGroups: data,
      },
      source,
    );
    const active = await PidPassengerProvider.open(directory, catalog);
    try {
      expect(await raw.getRouteById("route:pid:T")).toMatchObject({
        mode: "rail",
      });
      expect(
        await raw.getTripsByRouteId("route:pid:T", "2026-03-29"),
      ).toHaveLength(1);
      expect(await raw.getRouteGeometry("route:pid:T")).toHaveLength(1);
      expect(
        await raw.getDeparturesFromStop("stop:pid:RAIL", "2026-03-29", 0, 10),
      ).toHaveLength(1);

      expect(await active.getRouteById("route:pid:T")).toBeUndefined();
      expect(await active.getRouteById("route:pid:B")).toMatchObject({
        mode: "bus",
        busService: "regional",
        replacementTransport: true,
      });
      expect(
        await active.getTripsByRouteId("route:pid:T", "2026-03-29"),
      ).toEqual([]);
      expect(
        (await active.getTrips("2026-03-29"))
          .map(({ routeId }) => routeId)
          .sort(),
      ).toEqual(["route:pid:B", "route:pid:M"]);
      expect(
        await active.getTripsInServiceWindow("2026-03-29", 0, 95000, ["rail"]),
      ).toEqual([]);
      expect(await active.getRouteGeometry("route:pid:T")).toEqual([]);
      expect(await active.getTripGeometry("trip:pid:run3")).toBeUndefined();
      expect(await active.getShape("shape:pid:SR")).toBeUndefined();
      expect(await active.getRouteGeometry("route:pid:M")).toHaveLength(1);

      expect(await active.getStopById("stop:pid:RAIL")).toBeUndefined();
      expect(
        (await active.getStops()).every(({ modes }) => !modes.includes("rail")),
      ).toBe(true);
      expect((await active.getStopGroups()).map(({ name }) => name)).toEqual([
        "Hlavní nádraží",
        "Náměstí, jih",
      ]);
      expect(
        await active.getDeparturesFromStop(
          "stop:pid:RAIL",
          "2026-03-29",
          0,
          10,
        ),
      ).toEqual([]);
      expect(await active.getStopById("stop:pid:P2")).toMatchObject({
        modes: ["bus"],
        platform: "P2",
      });
      expect(active.resolveStop("stop:pid:CITY")).toEqual([
        "stop:pid:P1",
        "stop:pid:P2",
      ]);
      expect(
        await active.getCivilDepartures(
          catalog.places[0].id,
          "2026-03-30",
          "01:13:40",
          3,
        ),
      ).toMatchObject([
        {
          stopId: "stop:pid:P1",
          serviceDate: "2026-03-29",
          departureSeconds: 90820,
        },
      ]);

      const query = {
        from: catalog.places[2].id,
        to: catalog.places[0].id,
        civilDate: "2026-03-29",
        time: "07:00",
        horizonMinutes: 150,
        maxTransfers: 0,
      } as const;
      const prepared = await preparePidProbe(
        active,
        query,
        active.getMaximumServiceSecond(),
      );
      expect(
        prepared.timetable.every(({ route }) => route.mode !== "rail"),
      ).toBe(true);
      expect(
        routePidProbe(
          prepared,
          active.getPassengerNormalization(),
          createTransferIndex(active.getPassengerNormalization(), []),
          query,
        ),
      ).toBeUndefined();
    } finally {
      active.close();
      raw.close();
    }
  });
});

describe("qualified PID passenger snapshots", () => {
  it("keeps the active pair through validation failures, compares updates and rolls back atomically", async () => {
    const base = join(root, "passenger-lifecycle");
    await mkdir(join(base, "feeds"), { recursive: true });
    const dates = ["2026-03-23", "2026-03-24"] as const;
    async function prepare(
      id: string,
      date: (typeof dates)[number],
      name: string,
    ) {
      const feed = zipFiles({
        ...tables,
        "feed_info.txt": tables["feed_info.txt"].replace(
          "20260323",
          date.replaceAll("-", ""),
        ),
      });
      const archive = join(base, "feeds", id + ".zip");
      const sha256 = (b: Buffer) =>
        createHash("sha256").update(b).digest("hex");
      await writeFile(archive, feed);
      await importGtfsSnapshot(
        archive,
        join(base, "snapshots", id),
        pidGtfsAdapter,
        {
          retrievedAt: date + "T06:00:00Z",
          archiveBytes: feed.length,
          sha256: sha256(feed),
        },
      );
      const catalogDir = join(base, "catalog-" + id);
      await mkdir(catalogDir);
      const publishedAt = date + "T04:15:00";
      const bytes = Buffer.from(
        JSON.stringify({
          generatedAt: publishedAt,
          dataFormatVersion: "3",
          stopGroups: [
            {
              name,
              uniqueName: name,
              districtCode: "AB",
              municipality: "Praha",
              node: 10,
              avgLat: 50.08,
              avgLon: 14.43,
              stops: [
                {
                  id: "10/1",
                  lat: 50.083,
                  lon: 14.436,
                  gtfsIds: ["P1"],
                  platform: "1",
                  lines: [],
                },
              ],
            },
          ],
        }),
      );
      await writeFile(join(catalogDir, "stops.json"), bytes);
      await writeFile(
        join(catalogDir, "source.json"),
        JSON.stringify({
          url: "https://data.pid.cz/stops/json/stops.json",
          sha256: sha256(bytes),
          bytes: bytes.length,
          retrievedAt: date + "T06:00:00Z",
          publishedAt,
          license: "CC BY 4.0",
          publisher: "Fixture",
        }),
      );
      return catalogDir;
    }
    const a = "20260323T060000000Z-000000000001";
    const b = "20260324T060000000Z-000000000002";
    expect(await getPidPassengerHealth(base, dates[0])).toMatchObject({
      status: "missing",
      usable: false,
    });
    const first = await prepare(a, dates[0], "Nádraží");
    const second = await prepare(b, dates[1], "Nové nádraží");
    expect(await getPidBetaCapability(base, dates[0])).toMatchObject({
      providerId: "pid",
      designation: "Beta",
      status: "unavailable",
      canSearch: false,
      normalSearchEnabled: false,
    });
    await qualifyPidPair(base, a, first);
    await activatePidPassengerPair(base, a);
    const lock = join(base, ".passenger-update.lock");
    await writeFile(lock, "test");
    expect(await getPidPassengerHealth(base, dates[0])).toMatchObject({
      status: "updating",
      usable: true,
      current: a,
    });
    await expect(qualifyPidPair(base, b, second)).rejects.toMatchObject({
      code: "EEXIST",
    });
    await rm(lock);
    await expect(qualifyPidPair(base, b, first)).rejects.toThrow(
      "same publication date",
    );
    expect(await getPidPassengerHealth(base, dates[0])).toMatchObject({
      status: "ready",
      current: a,
    });
    expect((await qualifyPidPair(base, b, second)).comparison).toMatchObject({
      added: 0,
      removed: 0,
      renamed: 1,
    });
    await activatePidPassengerPair(base, b);
    const capability = await getPidBetaCapability(base, dates[1], {
      likelyTransferGroups: 1,
      groupsWithWalking: 0,
      traversablePoles: 0,
    });
    expect(capability).toMatchObject({
      status: "degraded",
      canSearch: true,
      normalSearchEnabled: false,
      wheelchairFilterAvailable: false,
      timetable: {
        serviceDates: { start: dates[1] },
        catalogPublishedAtPrague: dates[1] + "T04:15:00",
      },
    });
    expect(capability.modes).not.toContain("rail");
    expect(await getPidBetaCapability(base, "2026-04-06")).toMatchObject({
      status: "stale",
      canSearch: false,
    });
    const startup = await openPidVersionSet(base, { searchStartup: true });
    try {
      expect(startup.startDate).toBe(dates[0]);
      expect(startup.versions.map((v) => v.id)).toEqual([b]);
      expect(startup.needsHistory(dates[0])).toBe(true);
      expect(startup.needsHistory(dates[1])).toBe(true);
      expect(startup.needsHistory("2026-04-04")).toBe(false);
      const expanded = await startup.includeHistory();
      expect(expanded.map((v) => v.id)).toEqual([a, b]);
      expect(expanded[1].provider).toBe(startup.versions[0].provider);
      expect((await startup.includeHistory())[0]).toBe(expanded[0]);
    } finally {
      startup.close();
    }
    const old = await openPidPassengerPair(base, dates[0]);
    const current = await openPidPassengerPair(base, dates[1]);
    try {
      expect(old.id).toBe(a);
      expect(current.id).toBe(b);
      expect((await old.provider.getStopGroups())[0].id).toBe(
        (await current.provider.getStopGroups())[0].id,
      );
    } finally {
      old.provider.close();
      current.provider.close();
    }
    expect(await getPidPassengerHealth(base, "2026-04-06")).toMatchObject({
      status: "stale",
      usable: false,
    });
    await rollbackPidPassengerPair(base);
    expect(await getPidPassengerHealth(base, dates[0])).toMatchObject({
      status: "rolled-back",
      usable: true,
      current: a,
      previous: b,
    });
    await rm(join(base, "qualified", a, "pair.json"));
    expect(await getPidPassengerHealth(base, dates[0])).toMatchObject({
      status: "invalid",
      usable: false,
    });
  });
});
