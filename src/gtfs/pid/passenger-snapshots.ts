import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import type { ServiceDate } from "../../transport/model";
import type { StopGroupId, NetworkRoute } from "../../transport/network";
import type { GtfsManifest } from "../importer.ts";
import {
  pidStopCatalogUrl,
  readPidStopCatalog,
  parsePidStopCatalog,
  verifiedCatalogBytes,
  type PidStopCatalog,
} from "./catalog.ts";
import { PidStaticProvider } from "./PidStaticProvider.ts";
import { timetableArtifact } from "./search-index.ts";
import { startupArtifact } from "./startup-artifact.ts";
import { assignPlaceIds, type PlaceIdentity } from "./place-identity.ts";
import {
  PidPassengerProvider,
  pidPassengerModes,
} from "./PidPassengerProvider.ts";
import {
  pragueCivilTime,
  pragueInstant,
  serviceWindows,
} from "./service-time.ts";
import { readPidPathways } from "./walking.ts";

interface QualifiedPair {
  readonly id: string;
  readonly gtfsHash: string;
  readonly catalogHash: string;
  readonly basedOn?: string;
  readonly coverage: { start: ServiceDate; end: ServiceDate };
  readonly databaseBytes: number;
  readonly maximumServiceSecond?: number;
  readonly identities: readonly PlaceIdentity[];
  readonly placeIds: readonly StopGroupId[];
  readonly routes: readonly NetworkRoute[];
  readonly trips: number;
  readonly comparison: {
    added: number;
    removed: number;
    renamed: number;
    conflicts: number;
    changedRoutes: number;
  };
}

interface Pointer {
  readonly current: string;
  readonly previous?: string;
  readonly rolledBack: boolean;
}

const snapshotId = /^\d{8}T\d{9}Z-[a-f0-9]{12}$/;
const currentDate = () => pragueCivilTime(Math.floor(Date.now() / 1000)).date;

function directory(
  root: string,
  type: "qualified" | "snapshots" | "feeds",
  id: string,
) {
  if (!snapshotId.test(id)) throw new Error("Invalid PID snapshot ID");
  return join(root, type, type === "feeds" ? id + ".zip" : id);
}

async function json<T>(path: string) {
  return JSON.parse(
    await readFile(/* turbopackIgnore: true */ path, "utf8"),
  ) as T;
}

async function readPointer(root: string) {
  try {
    const pointer = await json<Pointer>(join(root, "passenger-active.json"));
    if (
      !snapshotId.test(pointer.current) ||
      (pointer.previous && !snapshotId.test(pointer.previous))
    ) {
      throw new Error("Invalid PID passenger pointer");
    }
    return pointer;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
}

// The immutable qualification record contains thousands of identity rows.
// Revalidate the pointer, file revision, manifest and SQLite size on every lease.
let recentPair: { key: string; pair: QualifiedPair } | undefined;
async function readPair(root: string, id: string) {
  const path = join(directory(root, "qualified", id), "pair.json");
  const info = await stat(/* turbopackIgnore: true */ path, { bigint: true });
  const key = [path, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(":");
  const pair =
    recentPair?.key === key ? recentPair.pair : await json<QualifiedPair>(path);
  const db = await stat(
    /* turbopackIgnore: true */ join(
      directory(root, "snapshots", id),
      "network.sqlite",
    ),
  );
  const manifest = await json<GtfsManifest>(
    join(directory(root, "snapshots", id), "manifest.json"),
  );
  if (
    pair.id !== id ||
    pair.gtfsHash !== manifest.source.sha256 ||
    pair.databaseBytes !== db.size ||
    !pair.placeIds.length ||
    !pair.routes.length ||
    pair.routes.some(({ mode }) => mode === "rail")
  ) {
    throw new Error("PID passenger snapshot is incomplete or invalid");
  }
  recentPair = { key, pair };
  return pair;
}

function qualifyCatalogIds(catalog: PidStopCatalog, pair: QualifiedPair) {
  if (catalog.source.sha256 !== pair.catalogHash)
    throw new Error("PID catalog evidence changed after qualification");
  const byPole = new Map(
    pair.identities
      .filter(({ retired }) => !retired)
      .flatMap((identity) =>
        identity.poles.map((pole) => [pole, identity.id] as const),
      ),
  );
  return {
    ...catalog,
    places: catalog.places.map((place) => {
      const id = byPole.get(place.poles[0].id);
      if (!id || !place.poles.every((pole) => byPole.get(pole.id) === id))
        throw new Error("PID place identity bundle is inconsistent");
      return { ...place, id };
    }),
  };
}

async function locked<T>(root: string, work: () => Promise<T>) {
  await mkdir(root, { recursive: true });
  const path = join(root, ".passenger-update.lock");
  await writeFile(path, String(process.pid), { flag: "wx" });
  try {
    return await work();
  } finally {
    await rm(path, { force: true });
  }
}

export async function downloadPidCatalog(output: string) {
  const response = await fetch(pidStopCatalogUrl, {
    signal: AbortSignal.timeout(90_000),
    redirect: "error",
  });
  if (!response.ok || !response.body)
    throw new Error("PID catalog download returned HTTP " + response.status);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  try {
    while (true) {
      const data = await reader.read();
      if (data.done) break;
      size += data.value.length;
      if (size > 64 * 1024 ** 2)
        throw new Error("PID catalog exceeds its local size limit");
      chunks.push(data.value);
    }
  } finally {
    await reader.cancel();
  }
  const bytes = Buffer.concat(chunks);
  const { generatedAt } = JSON.parse(bytes.toString("utf8")) as {
    generatedAt?: string;
  };
  await mkdir(output, { recursive: true });
  const source = {
    url: pidStopCatalogUrl,
    retrievedAt: new Date().toISOString(),
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    license: "CC BY 4.0",
    publisher: "ROPID / Pražská integrovaná doprava (PID)",
    publishedAt: generatedAt,
  };
  await Promise.all([
    writeFile(join(output, "stops.json"), bytes, { flag: "wx" }),
    writeFile(join(output, "source.json"), JSON.stringify(source, null, 2), {
      flag: "wx",
    }),
  ]);
}

export async function qualifyPidPair(
  root: string,
  id: string,
  catalogDir: string,
) {
  return locked(root, async () => {
    const started = performance.now();
    const snapshotDir = directory(root, "snapshots", id);
    const manifest = await json<GtfsManifest>(
      join(snapshotDir, "manifest.json"),
    );
    const catalog = await readPidStopCatalog(
      join(catalogDir, "stops.json"),
      join(catalogDir, "source.json"),
    );
    const { start, end } = manifest.advertisedRange;
    if (
      !start ||
      !end ||
      catalog.source.publishedAt.slice(0, 10) !== start ||
      start > end
    ) {
      throw new Error(
        "PID catalog and timetable must describe the same publication date",
      );
    }
    const archive = directory(root, "feeds", id);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(archive)) hash.update(chunk);
    if (hash.digest("hex") !== manifest.source.sha256)
      throw new Error("PID ZIP does not match the imported snapshot");
    const pathways = await readPidPathways(archive);
    const priorPointer = await readPointer(root);
    const prior = priorPointer
      ? await readPair(root, priorPointer.current)
      : undefined;
    if (prior && prior.coverage.start > start)
      throw new Error(
        "An older publication must be activated through rollback",
      );
    const identity = assignPlaceIds(catalog, prior?.identities);
    const provider = await PidPassengerProvider.open(
      snapshotDir,
      identity.catalog,
    );
    try {
      const groups = await provider.getStopGroups();
      const routes = await provider.getRoutes();
      const tripCount = manifest.counts.trips;
      if (
        !groups.length ||
        !routes.length ||
        !tripCount ||
        routes.some(({ mode }) => mode === "rail")
      ) {
        throw new Error(
          "PID passenger candidate has no usable non-rail timetable",
        );
      }
      const changed = (a: number, b: number) => b < a * 0.75 || b > a * 1.25;
      if (
        prior &&
        (changed(prior.placeIds.length, groups.length) ||
          changed(prior.routes.length, routes.length) ||
          changed(prior.trips, tripCount))
      )
        throw new Error(
          "PID candidate has an unexpected count change over 25%",
        );
      const newIds = new Set(groups.map(({ id }) => id));
      const oldIds = new Set(prior?.placeIds);
      const oldRoutes = new Map(
        prior?.routes.map((route) => [route.id, route]),
      );
      const routeIds = new Set(routes.map(({ id }) => id));
      const comparison = {
        added: [...newIds].filter((id) => !oldIds.has(id)).length,
        removed: [...oldIds].filter((id) => !newIds.has(id)).length,
        renamed: identity.changes.renamed.length,
        conflicts: identity.changes.conflicts.length,
        changedRoutes:
          routes.filter(
            (route) =>
              JSON.stringify(route) !== JSON.stringify(oldRoutes.get(route.id)),
          ).length +
          [...oldRoutes.keys()].filter((id) => !routeIds.has(id)).length,
      };
      await provider.prepareSearch(root, id);
      const pair: QualifiedPair = {
        id,
        gtfsHash: manifest.source.sha256,
        catalogHash: catalog.source.sha256,
        basedOn: prior?.id,
        coverage: { start: start as ServiceDate, end: end as ServiceDate },
        databaseBytes: manifest.databaseBytes,
        maximumServiceSecond: provider.getMaximumServiceSecond(),
        identities: identity.identities,
        placeIds: [...newIds],
        routes,
        trips: tripCount,
        comparison,
      };
      const rootDir = join(root, "qualified");
      await mkdir(rootDir, { recursive: true });
      const stage = await mkdtemp(join(rootDir, ".candidate-"));
      try {
        await Promise.all([
          copyFile(join(catalogDir, "stops.json"), join(stage, "stops.json")),
          copyFile(join(catalogDir, "source.json"), join(stage, "source.json")),
          writeFile(join(stage, "pathways.json"), JSON.stringify(pathways)),
          writeFile(join(stage, "pair.json"), JSON.stringify(pair)),
          writeFile(
            join(stage, "changes.json"),
            JSON.stringify(identity.changes),
          ),
        ]);
        await saveStops(root, pair, provider, identity.catalog);
        await rename(stage, directory(root, "qualified", id));
      } finally {
        await rm(stage, { recursive: true, force: true });
      }
      return {
        id,
        comparison,
        pathways: pathways.length,
        durationMs: performance.now() - started,
      };
    } finally {
      provider.close();
    }
  });
}

async function swap(root: string, requested?: string) {
  return locked(root, async () => {
    const started = performance.now();
    const prior = await readPointer(root);
    const id = requested ?? prior?.previous;
    if (!id) throw new Error("No previous PID passenger snapshot");
    if (prior?.current === id)
      return { id, durationMs: performance.now() - started };
    const pair = await readPair(root, id);
    const path = directory(root, "qualified", pair.id);
    qualifyCatalogIds(
      await readPidStopCatalog(
        join(path, "stops.json"),
        join(path, "source.json"),
      ),
      pair,
    );
    if (requested && pair.basedOn !== prior?.current) {
      throw new Error(
        "PID candidate was compared against a different active snapshot",
      );
    }
    const next = join(root, ".passenger-active-" + randomUUID());
    try {
      await writeFile(
        next,
        JSON.stringify({
          current: id,
          previous: prior?.current,
          rolledBack: !requested,
        }),
        { flag: "wx", flush: true },
      );
      await rename(next, join(root, "passenger-active.json"));
      return { id, durationMs: performance.now() - started };
    } finally {
      await rm(next, { force: true });
    }
  });
}

export const activatePidPassengerPair = (root: string, id: string) =>
  swap(root, id);
export const rollbackPidPassengerPair = (root: string) => swap(root);

export async function getPidPassengerHealth(
  root: string,
  date = currentDate(),
) {
  const updating = await Promise.any(
    [".passenger-update.lock", ".passenger-download.lock"].map((file) =>
      stat(
        /* turbopackIgnore: true */ join(
          /* turbopackIgnore: true */ root,
          file,
        ),
      ),
    ),
  ).then(
    () => true,
    () => false,
  );
  try {
    const pointer = await readPointer(root);
    if (!pointer)
      return {
        status: updating ? "updating" : "missing",
        usable: false,
        updating,
      } as const;
    const pair = await readPair(root, pointer.current);
    const covered = date >= pair.coverage.start && date <= pair.coverage.end;
    return {
      status: !covered
        ? "stale"
        : updating
          ? "updating"
          : pointer.rolledBack
            ? "rolled-back"
            : "ready",
      usable: covered,
      updating,
      current: pointer.current,
      previous: pointer.previous,
      coverage: pair.coverage,
    } as const;
  } catch (error) {
    return {
      status: "invalid",
      usable: false,
      updating,
      reason: String(error),
    } as const;
  }
}

export async function openPidPassengerPair(root: string, date: ServiceDate) {
  const pointer = await readPointer(root);
  if (!pointer)
    throw new Error("No qualified PID passenger snapshot is active");
  // Use the previous paired catalog only for dates before the current publication. Never silently fall back for stale future dates.
  const active = await readPair(root, pointer.current);
  const pair =
    date < active.coverage.start && pointer.previous
      ? await readPair(root, pointer.previous)
      : active;
  if (date < pair.coverage.start || date > pair.coverage.end)
    throw new Error("No qualified PID snapshot covers the requested date");
  return openQualifiedPair(root, pair);
}

type PreparedStops = {
  catalog: PidStopCatalog;
  normalization: ReturnType<PidPassengerProvider["getPassengerNormalization"]>;
  rules: Awaited<ReturnType<PidPassengerProvider["getTransferRules"]>>;
};

function stopArtifact(root: string, pair: QualifiedPair) {
  // Includes the qualified identity mapping, not just the raw catalog hash.
  return startupArtifact<PreparedStops>(join(root, "search-index", "stops"), [
    "passenger-stops-v1",
    pidPassengerModes,
    createHash("sha256").update(JSON.stringify(pair)).digest("hex"),
  ]);
}

async function saveStops(
  root: string,
  pair: QualifiedPair,
  provider: PidPassengerProvider,
  catalog: PidStopCatalog,
) {
  await stopArtifact(root, pair).write({
    catalog,
    normalization: provider.getPassengerNormalization(),
    rules: await provider.getTransferRules(),
  });
}

async function openQualifiedPair(
  root: string,
  pair: QualifiedPair,
  indexed = false,
) {
  const path = directory(root, "qualified", pair.id);
  const snapshot = directory(root, "snapshots", pair.id);
  const artifact = stopArtifact(root, pair);
  const [{ buf, source }, pathways, cached] = await Promise.all([
    verifiedCatalogBytes(join(path, "stops.json"), join(path, "source.json")),
    json<Awaited<ReturnType<typeof readPidPathways>>>(
      join(path, "pathways.json"),
    ),
    indexed ? artifact.read() : undefined,
  ]);
  if (source.sha256 !== pair.catalogHash)
    throw new Error("PID catalog evidence changed after qualification");
  const catalog = cached
    ? { ...cached.catalog, source }
    : qualifyCatalogIds(
        parsePidStopCatalog(JSON.parse(buf.toString("utf8")), source),
        pair,
      );
  const provider = cached
    ? PidPassengerProvider.restore(
        snapshot,
        catalog,
        cached.normalization,
        cached.rules,
        pair.maximumServiceSecond,
      )
    : await PidPassengerProvider.open(
        snapshot,
        catalog,
        pair.maximumServiceSecond,
      );
  try {
    if (indexed) {
      await provider.prepareSearch(root, pair.id);
      if (!cached) await saveStops(root, pair, provider, catalog);
    }
    return {
      id: pair.id,
      coverage: pair.coverage,
      provider,
      catalog,
      pathways,
      artifactKey: artifact.key,
    };
  } catch (error) {
    provider.close();
    throw error;
  }
}

// Older qualifications predate the maximum-service-time field. Derive the
// exact bound once instead of guessing how long a night trip can run.
async function previousMaximum(root: string, pair: QualifiedPair) {
  if (pair.maximumServiceSecond !== undefined) return pair.maximumServiceSecond;
  const artifact = startupArtifact<number>(
    join(root, "search-index", "bounds"),
    ["max-service-v1", pair.id, pair.gtfsHash, pair.databaseBytes],
  );
  const saved = await artifact.read();
  if (saved !== undefined && Number.isSafeInteger(saved) && saved >= 0)
    return saved;
  const previous = new PidStaticProvider(directory(root, "snapshots", pair.id));
  try {
    const prepared = await timetableArtifact(
      root,
      pair.id,
      previous.manifest,
      pidPassengerModes,
    ).read();
    const maximum = prepared?.maximum ?? previous.getMaximumServiceSecond();
    await artifact.write(maximum);
    return maximum;
  } finally {
    previous.close();
  }
}

export async function openPidVersionSet(
  root: string,
  options?: { searchStartup: true },
) {
  const indexed = !!options?.searchStartup;
  // Read the active pointer exactly once. An activation during the request affects only later requests.
  const pointer = await readPointer(root);
  if (!pointer)
    throw new Error("No qualified PID passenger snapshot is active");
  const active = await readPair(root, pointer.current);
  const previous = pointer.previous
    ? await readPair(root, pointer.previous)
    : undefined;
  const older =
    previous && previous.coverage.start < active.coverage.start
      ? previous
      : undefined;
  const opened: Awaited<ReturnType<typeof openQualifiedPair>>[] = [];
  try {
    if (older && !indexed) opened.push(await openQualifiedPair(root, older));
    const current = await openQualifiedPair(root, active, indexed);
    opened.push(current);
    // Keep the earlier publication pinned by metadata. Only searches that could
    // use its civil dates or extended-hour services need its full provider.
    const maximum = Math.max(
      indexed ? current.provider.getMaximumServiceSecond() : 0,
      older && indexed ? await previousMaximum(root, older) : 0,
    );
    const previousIds = new Set(older?.placeIds);
    return {
      versions: [...opened],
      startDate: older?.coverage.start ?? active.coverage.start,
      needsHistory(date: string, endpoints: readonly StopGroupId[] = []) {
        if (!older || !indexed) return false;
        if (
          date <= active.coverage.start ||
          endpoints.some(
            (id) =>
              previousIds.has(id) && !current.provider.resolveStop(id).length,
          )
        )
          return true;
        // Reachability rounds the start down to the hour. Include a full
        // hour of margin as well as previous service days on DST boundaries.
        const start = pragueInstant(date, "00:00") - 3600;
        return serviceWindows(start, start + 3600, maximum).some(
          (w) => w.serviceDate < active.coverage.start,
        );
      },
      async includeHistory() {
        if (older && opened.length === 1)
          opened.unshift(await openQualifiedPair(root, older, indexed));
        return [...opened];
      },
      close() {
        for (const row of opened) row.provider.close();
      },
    };
  } catch (error) {
    for (const row of opened) row.provider.close();
    throw error;
  }
}
