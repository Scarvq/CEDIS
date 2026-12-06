import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";
import {
  mkdir,
  mkdtemp,
  rename,
  rm,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import type { NetworkMode } from "../transport/network";
import type { Fields } from "./reader.ts";
import { openGtfsZip } from "./reader.ts";
import {
  activeOnDate,
  buildReadIndexes,
  networkMode,
  schema,
  serviceDayParameters,
  snapshotVersion,
} from "./schema.ts";

type Archive = Awaited<ReturnType<typeof openGtfsZip>>;
type ExtensionTable = "stops" | "routes" | "trips" | "calls";

export interface FeedIdentity {
  readonly providerId: string;
  readonly regionName: string;
  readonly url: string;
  readonly documentation: string;
  readonly license: string;
  readonly attribution: string;
}

export interface FeedRetrieval {
  readonly retrievedAt: string;
  readonly sha256: string;
  readonly archiveBytes: number;
}

export interface StopGroupingInput {
  readonly externalId: string;
  readonly name: string;
  readonly modes: readonly NetworkMode[];
  readonly extensions: string | null;
}

export interface GtfsAdapter {
  readonly identity: FeedIdentity;
  readonly timeZone?: string;
  extensions?(
    table: ExtensionTable,
    row: Fields,
  ): Record<string, unknown> | null;
  transferMaxWait?(row: Fields): number | null;
  readExtraTables?(archive: Archive, db: DatabaseSync): Promise<void>;
  stopGroup?(stop: StopGroupingInput): string | null | undefined;
}

export interface GtfsManifest {
  readonly version: typeof snapshotVersion;
  readonly source: FeedIdentity & FeedRetrieval;
  readonly timeZone: string;
  readonly publisher?: string;
  readonly advertisedRange: { start: string | null; end: string | null };
  readonly serviceRange: { start: string; end: string };
  readonly counts: Record<
    | "agencies"
    | "stops"
    | "stopGroups"
    | "boardableStops"
    | "routes"
    | "trips"
    | "calls"
    | "shapes"
    | "shapePoints"
    | "transfers"
    | "timedTransfers"
    | "calendars"
    | "exceptions",
    number
  >;
  readonly importMs: number;
  readonly databaseBytes: number;
  readonly peakRssBytes: number;
}

function columns(list: string) {
  return list.split(" ");
}

async function ingest(
  archive: Archive,
  db: DatabaseSync,
  adapter: GtfsAdapter,
) {
  function insert(table: string, count: number) {
    // All table names and column counts here come from the importer, never the feed.
    const statement = db.prepare(
      "INSERT INTO " +
        table +
        " VALUES (" +
        Array(count).fill("?").join(",") +
        ")",
    );
    return (...values: SQLInputValue[]) => statement.run(...values);
  }
  function ext(table: ExtensionTable, row: Fields) {
    const value = adapter.extensions?.(table, row);
    return value ? JSON.stringify(value) : null;
  }

  const agency = insert("agencies", 5);
  let timezone: string | undefined = adapter.timeZone;
  const agencyIds: (string | null)[] = [];
  await archive.table(
    "agency.txt",
    columns("agency_name agency_url agency_timezone"),
    (row) => {
      const zone = row.required("agency_timezone");
      new Intl.DateTimeFormat("en", { timeZone: zone });
      timezone ??= zone;
      if (timezone !== zone)
        throw new Error(
          "expected agency_timezone " + timezone + ", found " + zone,
        );
      const id = row.text("agency_id");
      agencyIds.push(id);
      const website = row.required("agency_url");
      if (!["http:", "https:"].includes(new URL(website).protocol))
        throw new Error("agency_url must be HTTP(S)");
      agency(
        id ?? "",
        row.required("agency_name"),
        website,
        zone,
        row.text("agency_lang"),
      );
    },
  );
  if (agencyIds.length > 1 && agencyIds.includes(null))
    throw new Error("agency.txt: agency_id is required for multiple agencies");
  const defaultAgency =
    agencyIds.length === 1 ? (agencyIds[0] ?? "") : undefined;

  const stop = insert("stops", 9);
  await archive.table("stops.txt", columns("stop_id"), (row) => {
    const kind = row.integer("location_type", 4) ?? 0;
    const lat = row.decimal("stop_lat", -90, 90);
    const lon = row.decimal("stop_lon", -180, 180);
    const parent = row.text("parent_station");
    if (
      (kind <= 2 && (lat === null || lon === null)) ||
      (lat === null) !== (lon === null)
    ) {
      throw new Error("stop_lat and stop_lon must describe the location");
    }
    if (kind >= 2 && parent === null)
      throw new Error("parent_station is required for this location_type");
    if (kind === 1 && parent !== null)
      throw new Error("a station cannot have a parent_station");
    stop(
      row.required("stop_id"),
      kind <= 2 ? row.required("stop_name") : (row.text("stop_name") ?? ""),
      lat,
      lon,
      kind,
      parent,
      row.text("platform_code"),
      row.text("zone_id"),
      ext("stops", row),
    );
  });

  const route = insert("routes", 7);
  await archive.table("routes.txt", columns("route_id route_type"), (row) => {
    const agencyId = row.text("agency_id") ?? defaultAgency;
    if (agencyId === undefined)
      throw new Error("agency_id is required for multiple agencies");
    const routeType = row.integer("route_type");
    if (routeType === null) throw new Error("route_type is required");
    const longName = row.text("route_long_name");
    const lineCode = row.text("route_short_name") ?? longName;
    if (lineCode === null)
      throw new Error("route_short_name or route_long_name is required");
    route(
      row.required("route_id"),
      agencyId,
      lineCode,
      longName,
      networkMode(routeType),
      routeType,
      ext("routes", row),
    );
  });

  if (!archive.has("calendar.txt") && !archive.has("calendar_dates.txt")) {
    throw new Error("GTFS archive requires calendar.txt or calendar_dates.txt");
  }
  const service = insert("services", 4);
  const weekdays = columns(
    "monday tuesday wednesday thursday friday saturday sunday",
  );
  await archive.table(
    "calendar.txt",
    ["service_id", ...weekdays, "start_date", "end_date"],
    (row) => {
      const start = row.date("start_date");
      const end = row.date("end_date");
      if (start > end) throw new Error("end_date precedes start_date");
      const mask = weekdays.reduce((bits, day, i) => {
        const runs = row.integer(day, 1);
        if (runs === null) throw new Error(day + " is required");
        return bits | (runs << i);
      }, 0);
      service(row.required("service_id"), start, end, mask);
    },
    true,
  );
  const exception = insert("exceptions", 3);
  const serviceFromException = db.prepare(
    "INSERT OR IGNORE INTO services VALUES (?,NULL,NULL,0)",
  );
  await archive.table(
    "calendar_dates.txt",
    columns("service_id date exception_type"),
    (row) => {
      const id = row.required("service_id");
      const type = row.integer("exception_type", 2);
      if (type !== 1 && type !== 2)
        throw new Error("exception_type must be 1 or 2");
      serviceFromException.run(id);
      exception(id, row.date("date"), type === 1 ? 1 : 0);
    },
    true,
  );

  const shape = db.prepare("INSERT OR IGNORE INTO shapes VALUES (?)");
  const shapePoint = insert("shape_points", 5);
  let lastShape: string | undefined;
  await archive.table(
    "shapes.txt",
    columns("shape_id shape_pt_lat shape_pt_lon shape_pt_sequence"),
    (row) => {
      const id = row.required("shape_id");
      const lat = row.decimal("shape_pt_lat", -90, 90);
      const lon = row.decimal("shape_pt_lon", -180, 180);
      const sequence = row.integer("shape_pt_sequence");
      if (lat === null || lon === null || sequence === null)
        throw new Error(
          "shape point requires latitude, longitude and sequence",
        );
      if (lastShape !== id) {
        shape.run(id);
        lastShape = id;
      }
      shapePoint(
        id,
        sequence,
        lat,
        lon,
        row.decimal("shape_dist_traveled", 0, Number.MAX_VALUE),
      );
    },
    true,
  );

  const trip = insert("trips", 9);
  await archive.table(
    "trips.txt",
    columns("trip_id route_id service_id"),
    (row) => {
      trip(
        row.required("trip_id"),
        row.required("route_id"),
        row.required("service_id"),
        row.text("shape_id"),
        row.integer("direction_id", 1),
        row.text("trip_headsign"),
        row.text("trip_short_name"),
        row.text("block_id"),
        ext("trips", row),
      );
    },
  );

  const call = insert("calls", 10);
  await archive.table(
    "stop_times.txt",
    columns("trip_id stop_id stop_sequence arrival_time departure_time"),
    (row) => {
      const sequence = row.integer("stop_sequence");
      if (sequence === null) throw new Error("stop_sequence is required");
      const arrival = row.time("arrival_time");
      const departure = row.time("departure_time");
      if (arrival !== null && departure !== null && departure < arrival) {
        throw new Error("departure_time precedes arrival_time");
      }
      const timepoint = row.integer("timepoint", 1);
      if (timepoint === 1 && (arrival === null || departure === null))
        throw new Error("exact calls require both times");
      call(
        row.required("trip_id"),
        sequence,
        row.required("stop_id"),
        arrival,
        departure,
        row.integer("pickup_type", 3) ?? 0,
        row.integer("drop_off_type", 3) ?? 0,
        row.decimal("shape_dist_traveled", 0, Number.MAX_VALUE),
        timepoint ?? 1,
        ext("calls", row),
      );
    },
  );

  const transfer = insert("transfers", 10);
  await archive.table(
    "transfers.txt",
    columns("transfer_type"),
    (row) => {
      const from = row.text("from_stop_id");
      const to = row.text("to_stop_id");
      const fromRoute = row.text("from_route_id");
      const toRoute = row.text("to_route_id");
      const fromTrip = row.text("from_trip_id");
      const toTrip = row.text("to_trip_id");
      const policy = row.integer("transfer_type", 5) ?? 0;
      const minimum = row.integer("min_transfer_time");
      if (policy <= 3 && (!from || !to))
        throw new Error("stop IDs required for transfer types 0-3");
      if (policy >= 4 && (!fromTrip || !toTrip))
        throw new Error("trip IDs required for transfer types 4-5");
      if (policy === 2 && minimum === null)
        throw new Error("min_transfer_time required for transfer_type 2");
      const externalId = JSON.stringify([
        from,
        to,
        fromRoute,
        toRoute,
        fromTrip,
        toTrip,
      ]);
      transfer(
        externalId,
        from,
        to,
        fromRoute,
        toRoute,
        fromTrip,
        toTrip,
        policy,
        minimum,
        adapter.transferMaxWait?.(row) ?? null,
      );
    },
    true,
  );
  await adapter.readExtraTables?.(archive, db);

  let publisher: string | undefined;
  const advertisedRange: GtfsManifest["advertisedRange"] = {
    start: null,
    end: null,
  };
  const count = await archive.table(
    "feed_info.txt",
    columns("feed_publisher_name feed_publisher_url feed_lang"),
    (row) => {
      publisher = row.required("feed_publisher_name");
      row.required("feed_publisher_url");
      row.required("feed_lang");
      advertisedRange.start = row.text("feed_start_date")
        ? row.date("feed_start_date")
        : null;
      advertisedRange.end = row.text("feed_end_date")
        ? row.date("feed_end_date")
        : null;
    },
    true,
  );
  if (
    count > 1 ||
    (advertisedRange.start &&
      advertisedRange.end &&
      advertisedRange.start > advertisedRange.end)
  ) {
    throw new Error(
      "feed_info.txt: expected a single publisher and valid date range",
    );
  }
  if (!timezone) throw new Error("agency.txt: no timezone");
  return { publisher, advertisedRange, timeZone: timezone };
}

type StopRow = {
  id: string;
  name: string;
  lat: number;
  lon: number;
  parent: string | null;
  station: string | null;
  station_name: string | null;
  station_lat: number | null;
  station_lon: number | null;
  extensions: string | null;
  modes: string;
};

function groupStops(db: DatabaseSync, adapter: GtfsAdapter) {
  db.exec(`
    INSERT INTO stop_modes
    SELECT DISTINCT c.stop, r.mode FROM calls c
    JOIN trips t ON t.id = c.trip JOIN routes r ON r.id = t.route
    JOIN stops p ON p.id = c.stop
    WHERE p.kind IN (0, 4) AND p.lat IS NOT NULL AND p.name <> ''
      AND (c.pickup != 1 OR c.dropoff != 1);
  `);
  const candidateStops = db.prepare(`
    SELECT p.*, s.id AS station, s.name AS station_name, s.lat AS station_lat, s.lon AS station_lon,
      group_concat(m.mode) AS modes
    FROM stop_modes m JOIN stops p ON p.id = m.stop
    LEFT JOIN stops parent ON parent.id = p.parent
    LEFT JOIN stops s ON s.id = CASE WHEN parent.kind = 1 THEN parent.id ELSE parent.parent END
    GROUP BY p.id ORDER BY p.id
  `);
  const group = db.prepare(
    "INSERT OR IGNORE INTO stop_groups VALUES (?, ?, ?, ?)",
  );
  const member = db.prepare("INSERT INTO stop_members VALUES (?, ?)");
  for (const raw of candidateStops.iterate()) {
    const row = raw as unknown as StopRow;
    const override = adapter.stopGroup?.({
      externalId: row.id,
      name: row.name,
      modes: row.modes.split(",") as NetworkMode[],
      extensions: row.extensions,
    });
    if (override === null) continue;
    const key = row.station
      ? "station:" + row.station
      : (override ?? "stop:" + row.id);
    group.run(
      key,
      row.station_name ?? row.name,
      row.station_lat ?? row.lat,
      row.station_lon ?? row.lon,
    );
    member.run(row.id, key);
  }
}

function checkIntegrity(db: DatabaseSync) {
  const orphan = db
    .prepare("SELECT * FROM pragma_foreign_key_check LIMIT 1")
    .get();
  if (orphan)
    throw new Error("Unresolved GTFS reference: " + JSON.stringify(orphan));
  const integrityRules = [
    [
      "invalid station hierarchy",
      `
      SELECT p.id FROM stops p JOIN stops parent ON parent.id = p.parent
      WHERE (p.kind = 4 AND parent.kind != 0) OR (p.kind != 4 AND parent.kind != 1) LIMIT 1
    `,
    ],
    [
      "trip has fewer than two calls or missing first/last time",
      `
      SELECT id FROM trips WHERE
        (SELECT COUNT(*) FROM calls WHERE trip = trips.id) < 2 OR
        (SELECT departure FROM calls WHERE trip = trips.id ORDER BY sequence LIMIT 1) IS NULL OR
        (SELECT arrival FROM calls WHERE trip = trips.id ORDER BY sequence DESC LIMIT 1) IS NULL
      LIMIT 1
    `,
    ],
    [
      "trip times move backward between calls",
      `
      SELECT trip || '/' || sequence AS id FROM (
        SELECT trip, sequence, COALESCE(arrival, departure) AS instant,
          MAX(COALESCE(departure, arrival)) OVER (
            PARTITION BY trip ORDER BY sequence ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
          ) AS prior
        FROM calls
      ) WHERE instant < prior LIMIT 1
    `,
    ],
    [
      "shape has fewer than two points",
      "SELECT shape AS id FROM shape_points GROUP BY shape HAVING count(*) < 2 LIMIT 1",
    ],
    [
      "transfer route and trip disagree",
      `
      SELECT x.id FROM transfers x LEFT JOIN trips f ON f.id = x.from_trip LEFT JOIN trips t ON t.id = x.to_trip
      WHERE (x.from_route IS NOT NULL AND f.route <> x.from_route) OR
        (x.to_route IS NOT NULL AND t.route <> x.to_route) LIMIT 1
    `,
    ],
  ] as const;
  for (const [message, sql] of integrityRules) {
    const row = db.prepare(sql).get();
    if (row) throw new Error(message + ": " + String(row.id));
  }
}

function statistics(db: DatabaseSync) {
  function count(table: string, where = "") {
    return Number(
      db.prepare("SELECT count(*) AS n FROM " + table + where).get()?.n,
    );
  }
  const range = db
    .prepare(
      `
    SELECT min(first) AS start, max(last) AS end FROM (
      SELECT s.start AS first, s.end AS last FROM services s WHERE s.weekday_mask != 0
        AND EXISTS (SELECT 1 FROM trips t WHERE t.service = s.id)
      UNION ALL
      SELECT e.date, e.date FROM exceptions e WHERE e.runs = 1
        AND EXISTS (SELECT 1 FROM trips t WHERE t.service = e.service)
    )
  `,
    )
    .get();
  if (typeof range?.start !== "string" || typeof range.end !== "string")
    throw new Error("GTFS feed has no scheduled service");
  const scheduled = db.prepare(`
    SELECT 1 FROM services s WHERE ${activeOnDate}
      AND EXISTS (SELECT 1 FROM trips t WHERE t.service = s.id) LIMIT 1
  `);
  function activeBoundary(first: string, last: string, step: 1 | -1) {
    const date = new Date(first + "T00:00:00Z");
    while (true) {
      const current = date.toISOString().slice(0, 10);
      if (step === 1 ? current > last : current < last) break;
      if (scheduled.get(serviceDayParameters(current))) return current;
      if (current === last) break;
      date.setUTCDate(date.getUTCDate() + step);
    }
    throw new Error("GTFS feed has no active service dates");
  }
  return {
    serviceRange: {
      start: activeBoundary(range.start, range.end, 1),
      end: activeBoundary(range.end, range.start, -1),
    },
    counts: {
      agencies: count("agencies"),
      stops: count("stops"),
      stopGroups: count("stop_groups"),
      boardableStops: count("stop_members"),
      routes: count("routes"),
      trips: count("trips"),
      calls: count("calls"),
      shapes: count("shapes"),
      shapePoints: count("shape_points"),
      transfers: count("transfers"),
      timedTransfers: count("transfers", " WHERE policy=1"),
      calendars: count("services"),
      exceptions: count("exceptions"),
    },
  };
}

export async function importGtfsSnapshot(
  archivePath: string,
  snapshotDirectory: string,
  adapter: GtfsAdapter,
  retrieval: FeedRetrieval,
): Promise<GtfsManifest> {
  const start = performance.now();
  const destination = resolve(snapshotDirectory);
  await mkdir(dirname(destination), { recursive: true });
  const staging = await mkdtemp(join(dirname(destination), ".import-"));
  const database = join(staging, "network.sqlite");
  let published = false;
  try {
    const archive = await openGtfsZip(archivePath);
    let db: DatabaseSync | undefined;
    let metadata;
    let stats;
    try {
      db = new DatabaseSync(database);
      db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; " + schema);
      db.exec("BEGIN; PRAGMA defer_foreign_keys=ON;");
      metadata = await ingest(archive, db, adapter);
      checkIntegrity(db);
      groupStops(db, adapter);
      buildReadIndexes(db);
      stats = statistics(db);
      db.exec("COMMIT");
      if (db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok") {
        throw new Error("SQLite integrity check failed");
      }
    } finally {
      archive.close();
      db?.close();
    }
    const manifest: GtfsManifest = {
      version: snapshotVersion,
      source: { ...adapter.identity, ...retrieval },
      ...metadata,
      ...stats,
      importMs: Math.round(performance.now() - start),
      databaseBytes: (await stat(database)).size,
      peakRssBytes: process.resourceUsage().maxRSS * 1024,
    };
    await writeFile(
      join(staging, "manifest.json"),
      JSON.stringify(manifest, null, 2) + "\n",
      { flag: "wx" },
    );
    await rename(staging, destination);
    published = true;
    return manifest;
  } finally {
    if (!published) {
      for (const name of [
        "network.sqlite",
        "network.sqlite-journal",
        "manifest.json",
      ]) {
        await rm(join(staging, name), { force: true });
      }
      await rmdir(staging);
    }
  }
}
