import { createHash, randomUUID } from "node:crypto";
import { readFile, mkdir, writeFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { serialize, deserialize } from "node:v8";
import type { DatabaseSync } from "node:sqlite";
import type { RouteId, StopId } from "../../transport/model";
import type { NetworkMode } from "../../transport/network";
import type { GtfsManifest } from "../importer.ts";

// Only the data needed for pruning. The authoritative trip, shape and calls
// are still read from the pinned provider for the surviving candidates.
export interface SearchTable {
  key: string;
  stops: StopId[];
  routes: RouteId[];
  modes: NetworkMode[];
  services: string[];
  trips: string[];
  route: Uint32Array;
  service: Uint32Array;
  offsets: Uint32Array;
  stop: Uint32Array;
  arrival: Int32Array;
  departure: Int32Array;
  first: Int32Array;
  last: Int32Array;
  maximum: number;
  spans: number[];
  members: number[][];
  boardOffset: Uint32Array;
  boardTrip: Uint32Array;
  boardTime: Int32Array;
}
function compile(
  db: DatabaseSync,
  manifest: GtfsManifest,
  modes: readonly NetworkMode[],
  key: string,
): SearchTable {
  const stops: StopId[] = [],
    routes: RouteId[] = [],
    routeModes: NetworkMode[] = [],
    services: string[] = [],
    trips: string[] = [];
  const routeIds = new Map<string, number>(),
    stopIds = new Map<string, number>(),
    serviceIds = new Map<string, number>();
  const members: Set<number>[] = [],
    spans: number[] = [];
  for (const raw of db
    .prepare("SELECT id,mode FROM routes ORDER BY id")
    .iterate()) {
    const mode = raw.mode as NetworkMode;
    if (!modes.includes(mode) || mode === "rail") continue;
    routeIds.set(String(raw.id), routes.length);
    routes.push(`route:pid:${encodeURIComponent(String(raw.id))}`);
    routeModes.push(mode);
    members.push(new Set());
    spans.push(0);
  }
  const n = manifest.counts.trips,
    c = manifest.counts.calls;
  const route = new Uint32Array(n),
    service = new Uint32Array(n),
    offsets = new Uint32Array(n + 1),
    first = new Int32Array(n).fill(2147483647),
    last = new Int32Array(n).fill(-1);
  const stop = new Uint32Array(c),
    arrival = new Int32Array(c),
    departure = new Int32Array(c);
  const tripIds = new Map<string, number>();
  for (const t of db
    .prepare("SELECT id,route,service FROM trips ORDER BY id")
    .iterate()) {
    const r = routeIds.get(String(t.route));
    if (r === undefined) continue;
    const s = String(t.service);
    if (!serviceIds.has(s)) {
      serviceIds.set(s, services.length);
      services.push(s);
    }
    const i = trips.length;
    route[i] = r;
    service[i] = serviceIds.get(s)!;
    tripIds.set(String(t.id), i);
    trips.push(String(t.id));
  }
  let cursor = 0,
    next = 0,
    maximum = 0;
  // calls is WITHOUT ROWID, ordered by (trip,sequence). Stream it once.
  const stmt = db.prepare(
    "SELECT trip, stop,arrival,departure,pickup,dropoff FROM calls ORDER BY trip,sequence",
  );
  stmt.setReturnArrays(true);
  for (const row of stmt.iterate() as unknown as Iterable<
    [string, string, number | null, number | null, number, number]
  >) {
    const [id, pole, a, d, pick, drop] = row;
    maximum = Math.max(maximum, a ?? 0, d ?? 0);
    const i = tripIds.get(id);
    if (i === undefined) continue;
    while (next <= i) offsets[next++] = cursor;
    if (!stopIds.has(pole)) {
      stopIds.set(pole, stops.length);
      stops.push(`stop:pid:${encodeURIComponent(pole)}`);
    }
    const s = stopIds.get(pole)!;
    members[route[i]].add(s);
    stop[cursor] = s;
    arrival[cursor] = drop === 0 || drop === 3 ? (a ?? -1) : -1;
    departure[cursor] = pick === 0 || pick === 3 ? (d ?? -1) : -1;
    first[i] = Math.min(first[i], d ?? a ?? 2147483647);
    last[i] = Math.max(last[i], a ?? d ?? -1);
    cursor++;
  }
  if (cursor > c || trips.length > n)
    throw new Error("PID counts differ from the qualified manifest");
  while (next <= trips.length) offsets[next++] = cursor;
  for (let i = 0; i < trips.length; i++)
    spans[route[i]] = Math.max(spans[route[i]], last[i] - first[i]);
  const boardOffset = new Uint32Array(stops.length + 1);
  for (let i = 0; i < cursor; i++)
    if (departure[i] >= 0) boardOffset[stop[i] + 1]++;
  for (let i = 1; i < boardOffset.length; i++)
    boardOffset[i] += boardOffset[i - 1];
  const nextSlot = boardOffset.slice();
  const boardTrip = new Uint32Array(boardOffset[stops.length]),
    boardTime = new Int32Array(boardTrip.length);
  for (let trip = 0; trip < trips.length; trip++)
    for (let i = offsets[trip]; i < offsets[trip + 1]; i++) {
      if (departure[i] < 0) continue;
      const slot = nextSlot[stop[i]]++;
      boardTrip[slot] = trip;
      boardTime[slot] = departure[i];
    }
  return {
    boardOffset,
    boardTrip,
    boardTime,
    key,
    stops,
    routes,
    modes: routeModes,
    services,
    trips,
    route,
    service,
    offsets,
    stop: stop.subarray(0, cursor),
    arrival: arrival.subarray(0, cursor),
    departure: departure.subarray(0, cursor),
    first,
    last,
    maximum,
    spans,
    members: members.map((m) => Array.from(m)),
  };
}

export function timetableArtifact(
  root: string,
  id: string,
  manifest: GtfsManifest,
  modes: readonly NetworkMode[],
) {
  const key = JSON.stringify([
    2,
    id,
    manifest.source.sha256,
    manifest.databaseBytes,
    modes,
  ]);
  const directory = join(root, "search-index");
  const path = join(
    directory,
    createHash("sha256").update(key).digest("hex") + ".bin",
  );
  return {
    key,
    directory,
    path,
    async read() {
      try {
        const file = await readFile(/* turbopackIgnore: true */ path);
        const bytes = file.subarray(32);
        if (digest(bytes).equals(file.subarray(0, 32))) {
          const table = deserialize(bytes) as SearchTable;
          if (table.key === key) return table;
        }
      } catch {
        /* Missing, damaged or incompatible Node serialization. */
      }
    },
  };
}

const digest = (data: Buffer) => createHash("sha256").update(data).digest();
export async function prepareSearchTable(
  root: string,
  id: string,
  db: DatabaseSync,
  manifest: GtfsManifest,
  modes: readonly NetworkMode[],
) {
  const { key, directory, path, read } = timetableArtifact(
    root,
    id,
    manifest,
    modes,
  );
  const loaded = await read();
  if (loaded) return loaded;
  const table = compile(db, manifest, modes, key);
  const temporary = path + "." + randomUUID() + ".tmp";
  try {
    await mkdir(directory, { recursive: true });
    const data = serialize(table);
    await writeFile(temporary, Buffer.concat([digest(data), data]));
    await rename(temporary, path);
  } catch {
    await rm(temporary, { force: true }).catch(() => undefined);
  }
  return table;
}
