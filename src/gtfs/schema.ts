import type { DatabaseSync } from "node:sqlite";
import type { ServiceDate } from "../transport/model";
import type { NetworkMode } from "../transport/network";

export const schema = `
  CREATE TABLE agencies (id TEXT PRIMARY KEY, name TEXT NOT NULL, website TEXT NOT NULL, timezone TEXT NOT NULL, language TEXT) STRICT;
  CREATE TABLE stops (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL, lon REAL, kind INTEGER NOT NULL,
    parent TEXT REFERENCES stops(id), platform TEXT, fare_zone TEXT, extensions TEXT
  ) STRICT;
  CREATE TABLE routes (
    id TEXT PRIMARY KEY, agency TEXT NOT NULL REFERENCES agencies(id), line TEXT NOT NULL, name TEXT,
    mode TEXT NOT NULL, source_mode INTEGER NOT NULL, extensions TEXT
  ) STRICT;
  CREATE TABLE services (id TEXT PRIMARY KEY, start TEXT, end TEXT, weekday_mask INTEGER NOT NULL) STRICT;
  CREATE TABLE exceptions (
    service TEXT NOT NULL REFERENCES services(id), date TEXT NOT NULL, runs INTEGER NOT NULL,
    PRIMARY KEY (service, date)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE shapes (id TEXT PRIMARY KEY) STRICT;
  CREATE TABLE shape_points (
    shape TEXT NOT NULL REFERENCES shapes(id), sequence INTEGER NOT NULL,
    lat REAL NOT NULL, lon REAL NOT NULL, distance REAL, PRIMARY KEY (shape, sequence)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE trips (
    id TEXT PRIMARY KEY, route TEXT NOT NULL REFERENCES routes(id), service TEXT NOT NULL REFERENCES services(id),
    shape TEXT REFERENCES shapes(id), direction INTEGER, headsign TEXT, public_id TEXT, block TEXT, extensions TEXT
  ) STRICT;
  CREATE TABLE calls (
    trip TEXT NOT NULL REFERENCES trips(id), sequence INTEGER NOT NULL, stop TEXT NOT NULL REFERENCES stops(id),
    arrival INTEGER, departure INTEGER, pickup INTEGER NOT NULL, dropoff INTEGER NOT NULL, distance REAL,
    timepoint INTEGER NOT NULL, extensions TEXT, PRIMARY KEY (trip, sequence)
  ) STRICT, WITHOUT ROWID;
  CREATE TABLE transfers (
    id TEXT PRIMARY KEY, from_stop TEXT REFERENCES stops(id), to_stop TEXT REFERENCES stops(id),
    from_route TEXT REFERENCES routes(id), to_route TEXT REFERENCES routes(id),
    from_trip TEXT REFERENCES trips(id), to_trip TEXT REFERENCES trips(id), policy INTEGER NOT NULL,
    min_wait INTEGER, max_wait INTEGER
  ) STRICT;
  CREATE TABLE stop_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL) STRICT;
  CREATE TABLE stop_members (
    stop TEXT PRIMARY KEY REFERENCES stops(id), group_id TEXT NOT NULL REFERENCES stop_groups(id)
  ) STRICT;
  CREATE TABLE stop_modes (
    stop TEXT NOT NULL REFERENCES stops(id), mode TEXT NOT NULL, PRIMARY KEY (stop, mode)
  ) STRICT, WITHOUT ROWID;
`;

const baseModes: readonly NetworkMode[] = [
  "tram",
  "metro",
  "rail",
  "bus",
  "ferry",
  "cable-tram",
  "aerial-lift",
  "funicular",
  "other",
  "other",
  "other",
  "trolleybus",
  "monorail",
];
const extendedModes = new Map<number, NetworkMode>([
  [1, "rail"],
  [2, "bus"],
  [3, "rail"],
  [4, "metro"],
  [5, "metro"],
  [6, "metro"],
  [7, "bus"],
  [8, "trolleybus"],
  [9, "tram"],
  [10, "ferry"],
  [13, "aerial-lift"],
  [14, "funicular"],
]);

export function networkMode(code: number): NetworkMode {
  // Standard route types and the extended hierarchical codes used by some feeds.
  return (
    baseModes[code] ?? extendedModes.get(Math.floor(code / 100)) ?? "other"
  );
}

export function buildReadIndexes(db: DatabaseSync) {
  db.exec(`
    CREATE INDEX trip_by_route_service ON trips (route, service);
    CREATE INDEX calls_by_stop_departure ON calls (stop, departure);
    CREATE INDEX members_by_group ON stop_members (group_id);
    CREATE INDEX exceptions_by_date ON exceptions (date, service);
    CREATE INDEX trips_by_service ON trips (service);
    ANALYZE;
  `);
}

export const activeOnDate = `
  COALESCE(
    (SELECT e.runs FROM exceptions e WHERE e.service = s.id AND e.date = $date),
    COALESCE($date BETWEEN s.start AND s.end AND (s.weekday_mask & $weekday) != 0, 0)
  ) = 1
`;

export function serviceDayParameters(date: string) {
  // UTC arithmetic identifies the weekday of a calendar date, independent of host timezone.
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  return { $date: date, $weekday: 1 << ((day + 6) % 7) };
}

export const snapshotVersion = 1;

export function validServiceDate(value: string): value is ServiceDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
  );
}
