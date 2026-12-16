import "server-only";

import { startupArtifact } from "../gtfs/pid/startup-artifact";
import { journeyScore } from "../gtfs/pid/passenger-routing";
import { createPidReachability } from "./pid-reachability";
import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { getPidBetaCapability } from "../gtfs/pid/preview-capability";
import { openPidVersionSet } from "../gtfs/pid/passenger-snapshots";
import {
  createPidPreviewRouter,
  createPidVersionTimeline,
} from "../gtfs/pid/preview-routing";
import {
  pragueCivilTime,
  pragueInstant,
  serviceWindows,
} from "../gtfs/pid/service-time";
import { readPrecomputedPidWalkingGraphs } from "../gtfs/pid/walking-graph";
import { auditPidWalkingCoverage } from "../gtfs/pid/walking-coverage";
import {
  featureCollection,
  type MapPosition,
  type PassengerMapNetwork,
  type PassengerRouteFeature,
  type PassengerStopFeature,
} from "../maps/contract";
import type { ServiceDate, StopId } from "../transport/model";
import type { StopGroupId } from "../transport/network";
import { apiFailure, readBody } from "./http";
import { isPidMode, pidSource, pidUnavailable } from "./networks";
import { type PlannerStop, validServiceDate } from "./contract";
import type {
  PidConnection,
  PidJourneyLeg,
  PidJourneyTransfer,
  PidSearchQuery,
  PidSearchSuccess,
  PidStopCatalogResponse,
  ScheduledPidDeparture,
} from "./passenger-contract";
import { clipPidShape } from "./pid-shape";
import { civilMinute, pidTripDetail } from "./pid-trip";
import {
  departureReference,
  type BoardClock,
  type TripResolver,
} from "./scheduled-trip";
import { formatServiceMinute } from "./time";
import { parsePidQuery, RequestFailure, validPidPlace } from "./validate";

const dataRoot = () =>
  resolve(
    /* turbopackIgnore: true */ process.env.CEDIS_PID_DATA_DIR ??
      "data/gtfs/pid",
  );
const noStore = { "Cache-Control": "no-store" };
const dayMs = 86_400_000;

class PidUnavailable extends Error {}

type Pinned = Awaited<ReturnType<typeof openPidVersionSet>>;
type Routed = NonNullable<
  Awaited<
    ReturnType<Awaited<ReturnType<typeof createPidPreviewRouter>>["search"]>
  >
>;
interface PidRuntime {
  readonly published: Map<string, string[]>;
  history?: () => Promise<PidRuntime>;
  readonly exhausted: Set<string>;
  readonly cursors: Map<string, { key: string; after: number }>;
  readonly journeys: Map<string, Routed>;
  readonly reach: ReturnType<typeof createPidReachability>;
  readonly pinned: Pinned;
  readonly router: Awaited<ReturnType<typeof createPidPreviewRouter>>;
  readonly timeline: ReturnType<
    typeof createPidVersionTimeline<Pinned["versions"][number]>
  >;
  readonly searches: Map<string, Promise<Routed[]>>;
  readonly coverage: ReturnType<typeof auditPidWalkingCoverage> | undefined;
}

async function prepare(root: string, fingerprint: string): Promise<PidRuntime> {
  const pinned = await openPidVersionSet(root, { searchStartup: true });
  try {
    const runtime = await buildRuntime(root, fingerprint, pinned);
    let history: Promise<PidRuntime> | undefined;
    runtime.history = () =>
      (history ??= (async () => {
        const versions = await pinned.includeHistory();
        return buildRuntime(
          root,
          fingerprint,
          { ...pinned, versions },
          runtime.coverage,
        );
      })().catch((error) => {
        history = undefined;
        throw error;
      }));
    return runtime;
  } catch (error) {
    pinned.close();
    throw error;
  }
}

async function buildRuntime(
  root: string,
  fingerprint: string,
  pinned: Pinned,
  knownCoverage?: PidRuntime["coverage"],
): Promise<PidRuntime> {
  if (
    (await readFile(
      /* turbopackIgnore: true */ join(root, "passenger-active.json"),
      "utf8",
    )) !== fingerprint
  )
    throw new PidUnavailable();
  const graphs = await readPrecomputedPidWalkingGraphs(
    join(root, "walking"),
    pinned.versions.map(({ id }) => id),
  );
  const latest = pinned.versions.at(-1)!;
  const walking = graphs.get(latest.id);
  const cache = startupArtifact<NonNullable<PidRuntime["coverage"]>>(
    join(root, "search-index", "coverage"),
    ["walking-coverage-v1", latest.artifactKey, walking?.digest],
  );
  let coverage = knownCoverage;
  if (walking && !coverage) {
    coverage = await cache.read();
    if (!coverage) {
      coverage = auditPidWalkingCoverage(
        latest.provider.getPassengerNormalization(),
        walking.index,
        [],
        (stop) =>
          latest.provider.isPassengerCallAvailable(stop, latest.coverage.start),
      );
      await cache.write(coverage);
    }
  }
  const router = await createPidPreviewRouter(pinned.versions, [], graphs);
  const reach = createPidReachability(pinned.versions, graphs, {
    directory: join(root, "reachability-cache"),
    identity: JSON.stringify(
      pinned.versions.map((v) => [
        v.artifactKey,
        v.provider.searchTable?.key,
        v.pathways,
        graphs.get(v.id)?.digest,
      ]),
    ),
  });
  await reach.prepare();
  return {
    pinned,
    published: new Map(),
    exhausted: new Set(),
    cursors: new Map(),
    journeys: new Map(),
    reach,
    router,
    timeline: createPidVersionTimeline(pinned.versions),
    searches: new Map(),
    coverage,
  };
}

interface Lease {
  root: string;
  fingerprint: string;
  runtime: Promise<PidRuntime>;
  users: number;
}
declare global {
  var cedisPidRuntime: Lease | undefined;
}

function release(lease: Lease) {
  if (lease.users === 0 && globalThis.cedisPidRuntime !== lease)
    void lease.runtime.then(
      ({ pinned }) => pinned.close(),
      () => undefined,
    );
}

async function withPid<T>(
  context: string | PidSearchQuery | undefined,
  work: (
    runtime: PidRuntime,
    capability: Awaited<ReturnType<typeof getPidBetaCapability>>,
  ) => Promise<T>,
) {
  const root = dataRoot();
  const fingerprint = await readFile(
    /* turbopackIgnore: true */ join(root, "passenger-active.json"),
    "utf8",
  ).catch(() => undefined);
  const walkingFiles = await readdir(join(root, "walking")).catch(() => []);
  const walkingStamp = await Promise.all(
    walkingFiles
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map(async (name) => {
        const info = await stat(
          /* turbopackIgnore: true */ join(root, "walking", name),
        );
        return [name, info.size, info.mtimeMs];
      }),
  );
  const identity = JSON.stringify([fingerprint, walkingStamp]);
  const cached = globalThis.cedisPidRuntime;
  const known =
    cached?.root === root && cached.fingerprint === identity
      ? await cached.runtime.catch(() => undefined)
      : undefined;
  const capability = await getPidBetaCapability(
    root,
    undefined,
    known?.coverage,
  );

  if (capability.status === "unavailable" || !capability.canSearch)
    throw new PidUnavailable(capability.status);
  if (!fingerprint) throw new PidUnavailable();
  const previous = globalThis.cedisPidRuntime;
  let lease = previous;
  if (!lease || lease.root !== root || lease.fingerprint !== identity) {
    const opened: Lease = {
      root,
      fingerprint: identity,
      runtime: prepare(root, fingerprint),
      users: 0,
    };
    globalThis.cedisPidRuntime = lease = opened;
    void opened.runtime.catch(() => {
      if (globalThis.cedisPidRuntime === opened)
        globalThis.cedisPidRuntime = undefined;
    });
    if (previous) release(previous);
  }
  lease.users++;
  try {
    const runtime = await lease.runtime.catch(() => {
      throw new PidUnavailable();
    });
    if (runtime.pinned.versions.at(-1)?.id !== capability.snapshotId)
      throw new PidUnavailable();
    const date =
      typeof context === "object"
        ? context.serviceDate
        : (context ?? pragueCivilTime(Math.floor(Date.now() / 1000)).date);
    const ids =
      typeof context === "object"
        ? ([context.fromStopId, context.toStopId] as unknown as StopGroupId[])
        : undefined;
    const effective =
      runtime.history && runtime.pinned.needsHistory(date, ids)
        ? await runtime.history()
        : runtime;
    return await work(effective, capability);
  } finally {
    lease.users--;
    release(lease);
  }
}

const catalogs = new WeakMap<
  Pinned["versions"][number],
  Map<number, PlannerStop[]>
>();
function passengerPlaces(
  version: Pinned["versions"][number],
  date: ServiceDate,
): PlannerStop[] {
  const existing = catalogs.get(version);
  const epoch = version.provider.stopEpoch(date);
  const known = existing?.get(epoch);
  if (known) return known;
  const groups = new Map(
    version.provider.getStopGroupsOn(date).map((group) => [group.id, group]),
  );
  const active = new Set(groups.keys());
  const places = version.catalog.places.filter(({ id }) => active.has(id));
  const counts = new Map<string, number>();
  for (const { name } of places) counts.set(name, (counts.get(name) ?? 0) + 1);
  const items = places
    .map(({ id, name, uniqueName, municipality, poles }) => ({
      id: id as unknown as StopId,
      name: counts.get(name)! > 1 ? uniqueName : name,
      locality: municipality,
      canonicalName: name,
      modes: groups.get(id)?.modes.filter(isPidMode),
      serviceCount: new Set(
        poles.flatMap((pole) =>
          pole.lines
            .filter((line) => isPidMode(line.type))
            .map((line) => line.type + "/" + line.name),
        ),
      ).size,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "cs"));
  const dates = existing ?? new Map<number, PlannerStop[]>();
  dates.set(epoch, items);
  if (dates.size > 7) dates.delete(dates.keys().next().value!);
  catalogs.set(version, dates);
  return items;
}

function replyUnavailable(error: unknown) {
  const stale = error instanceof PidUnavailable && error.message === "stale";
  return Response.json(
    {
      ok: false,
      error: {
        code: "PROVIDER_UNAVAILABLE",
        message: stale
          ? "Jízdní řády PID již nejsou aktuální. Můžete přepnout na demonstrační region."
          : pidUnavailable,
      },
      health: stale ? "stale" : "unavailable",
    },
    { status: 503, headers: noStore },
  );
}

// The same five-day catalog is shared across dates until a pole's validity
// or a publication changes. Preserve chronological last-record-wins ordering.
const plannerCatalogs = new WeakMap<
  Pinned,
  Map<string, Promise<PlannerStop[]>>
>();
function plannerPlaces(
  pinned: Pinned,
  timeline: PidRuntime["timeline"],
  date: ServiceDate,
) {
  const sources = new Map<string, () => PlannerStop[]>();
  for (let offset = 0; offset < 5; offset++) {
    const day = new Date(Date.parse(date + "T00:00:00Z") + offset * dayMs)
      .toISOString()
      .slice(0, 10) as ServiceDate;
    const version = timeline.on(day);
    if (version)
      sources.set(
        version.artifactKey + ":" + version.provider.stopEpoch(day),
        () => passengerPlaces(version, day),
      );
  }
  const artifact = startupArtifact<PlannerStop[]>(
    join(dataRoot(), "search-index", "planner"),
    ["planner-v1", ...sources.keys()],
  );
  let cache = plannerCatalogs.get(pinned);
  if (!cache) plannerCatalogs.set(pinned, (cache = new Map()));
  let pending = cache.get(artifact.key);
  if (!pending) {
    pending = (async () => {
      const saved = await artifact.read();
      if (saved) return saved;
      const stops = new Map<string, PlannerStop>();
      for (const source of sources.values())
        for (const stop of source()) stops.set(stop.id, stop);
      const sorted = Array.from(stops.values()).sort((a, b) =>
        a.name.localeCompare(b.name, "cs"),
      );
      await artifact.write(sorted);
      return sorted;
    })();
    cache.set(artifact.key, pending);
    if (cache.size > 7) cache.delete(cache.keys().next().value!);
    void pending.catch(() => cache.delete(artifact.key));
  }
  return pending;
}

export async function listPidStops(request: Request) {
  const params = new URL(request.url).searchParams;
  const requested = params.get("date");
  if (
    params.size > (requested === null ? 0 : 1) ||
    (requested !== null && !validServiceDate(requested))
  )
    return apiFailure("INVALID_REQUEST", 400);
  try {
    return await withPid(
      requested ?? undefined,
      async ({ pinned, timeline, published }, capability) => {
        const current = pinned.versions.at(-1)!;
        const date =
          (requested as ServiceDate | null) ??
          pragueCivilTime(Math.floor(Date.now() / 1000)).date;
        const version = timeline.on(date);
        if (!version)
          return apiFailure("INVALID_SERVICE_DATE", 422, "serviceDate");
        const body: PidStopCatalogResponse = {
          ok: true,
          fictional: false,
          stops: await plannerPlaces(pinned, timeline, date),
          calendar: {
            startDate: pinned.startDate,
            endDate: current.coverage.end,
          },
          health: capability.status === "ready" ? "ready" : "degraded",
        };
        published.set(
          date,
          body.stops.map((stop) => stop.id),
        );
        if (published.size > 7)
          published.delete(published.keys().next().value!);
        return Response.json(body, { headers: noStore });
      },
    );
  } catch (error) {
    return replyUnavailable(error);
  }
}

function adaptJourney(result: Routed, query: PidSearchQuery): PidConnection {
  const minute = (epoch: number) => civilMinute(epoch, query.serviceDate);
  const stopNames: Record<StopId, string> = {};
  const nameAt = (stop: Routed["legs"][number]["boarding"]) => {
    stopNames[stop.node] = stop.name;
    return stop.node;
  };
  const legs = result.legs.map((leg): PidJourneyLeg => {
    if (!isPidMode(leg.route.mode)) throw new Error("Non-passenger PID mode");
    const trip = leg.trip;
    return {
      mode: leg.route.mode,
      routeId: leg.route.id,
      lineCode: leg.route.lineCode,
      tripId: trip.id,
      headsign: trip.headsign,
      boarding: {
        stopId: nameAt(leg.boarding),
        departure: minute(leg.departure),
        platform: leg.boarding.platform,
        requestStop: leg.requestStop.boarding,
      },
      alighting: {
        stopId: nameAt(leg.alighting),
        arrival: minute(leg.arrival),
        platform: leg.alighting.platform,
        requestStop: leg.requestStop.alighting,
      },
      intermediateStops: leg.calls
        .slice(1, -1)
        .flatMap(({ call, location }) => {
          if (!location || (call.pickup === "none" && call.dropOff === "none"))
            return [];
          return [
            {
              id: call.id,
              stopId: nameAt(location),
              arrival:
                call.arrivalSeconds === null
                  ? null
                  : minute(leg.anchor + call.arrivalSeconds),
              departure:
                call.departureSeconds === null
                  ? null
                  : minute(leg.anchor + call.departureSeconds),
            },
          ];
        }),
    };
  });
  const transfers = result.transfers.map(
    (transfer, index): PidJourneyTransfer => {
      const before = legs[index],
        after = legs[index + 1];
      const elapsed =
        result.legs[index + 1].departure - result.legs[index].arrival;
      const walk = transfer.walk?.seconds ?? 0;
      const knownDifferentPoles =
        result.legs[index].alighting.pole !==
        result.legs[index + 1].boarding.pole;
      return {
        fromTripId: before.tripId,
        toTripId: after.tripId,
        stopId: before.alighting.stopId,
        boardingStopId: after.boarding.stopId,
        arrival: before.alighting.arrival,
        departure: after.boarding.departure,
        waitMinutes: Math.floor((elapsed - walk) / 60),
        minimumMinutes: Math.ceil(transfer.minimumSeconds / 60),
        walkingMinutes: walk
          ? Math.ceil(walk / 60)
          : knownDifferentPoles
            ? Math.ceil(transfer.minimumSeconds / 60)
            : undefined,
      };
    },
  );
  const first = result.legs[0],
    last = result.legs.at(-1)!;
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        query.serviceDate,
        result.legs.map((leg) => [
          leg.timetableSnapshotId,
          leg.trip.id,
          leg.boardNode,
          leg.alightNode,
          leg.departure,
          leg.arrival,
        ]),
      ]),
    )
    .digest("hex")
    .slice(0, 32);
  return {
    id: `journey:pid-${digest}-${first.departure}`,
    fictional: false,
    provenance: { kind: "real", sourceId: "source:pid" },
    source: pidSource,
    fromStopId: legs[0].boarding.stopId,
    toStopId: legs.at(-1)!.alighting.stopId,
    serviceDate: query.serviceDate as ServiceDate,
    departure: minute(first.departure),
    arrival: minute(last.arrival),
    durationMinutes: Math.ceil((last.arrival - first.departure) / 60),
    transferCount: transfers.length,
    legs,
    transfers,
    stopNames,
  };
}

async function resolvePid(
  runtime: PidRuntime,
  query: PidSearchQuery,
  offset = 0,
  { immediate = false, batch = false, exact = false, near = false } = {},
) {
  const { router, timeline, searches, pinned } = runtime;
  const version = timeline.on(query.serviceDate as ServiceDate);
  if (!version)
    throw new RequestFailure("INVALID_SERVICE_DATE", "serviceDate", 422);
  const from = query.fromStopId as unknown as StopGroupId;
  const to = query.toStopId as unknown as StopGroupId;
  // Canonical IDs from a neighboring catalog are usable only when the pinned router can resolve them.
  if (
    !pinned.versions.some(({ provider }) => provider.resolveStop(from).length)
  )
    throw new RequestFailure("UNKNOWN_ORIGIN", "fromStopId");
  if (!pinned.versions.some(({ provider }) => provider.resolveStop(to).length))
    throw new RequestFailure("UNKNOWN_DESTINATION", "toStopId");
  const time = formatServiceMinute(query.departureFromMinutes);
  let start: number;
  try {
    start = pragueInstant(query.serviceDate, time);
  } catch {
    throw new RequestFailure(
      "INVALID_DEPARTURE_TIME",
      "departureFromMinutes",
      422,
    );
  }
  start += offset * 60;
  const endDate = pinned.versions.at(-1)!.coverage.end;
  const end = pragueInstant(endDate, "23:59:59");
  const remaining = 4320 - offset;
  const horizonMinutes = Math.min(
    near ? 45 : immediate ? 120 : Infinity,
    remaining,
    immediate
      ? 120
      : 120 +
          Math.ceil(
            (((query.maxTransfers ?? 3) + 1) *
              Math.max(
                ...pinned.versions.map((v) =>
                  v.provider.getMaximumTripSpan(query.allowedModes),
                ),
              )) /
              60,
          ) +
          (query.maxTransfers ?? 3) * 45,
    Math.floor((end - start) / 60),
  );
  if (horizonMinutes <= 0)
    throw new RequestFailure("INVALID_SERVICE_DATE", "serviceDate", 422);
  const maxServiceSecond = Math.max(
    ...pinned.versions.map(({ provider }) =>
      provider.getMaximumServiceSecond(),
    ),
  );
  if (
    serviceWindows(start, start + horizonMinutes * 60, maxServiceSecond).some(
      ({ serviceDate }) => !timeline.on(serviceDate),
    )
  )
    throw new RequestFailure("INVALID_SERVICE_DATE", "serviceDate", 422);
  const key = JSON.stringify([
    from,
    to,
    query.serviceDate,
    time,
    offset,
    immediate,
    near,
    batch,
    exact,
    query.maxTransfers,
    query.allowedModes?.slice().sort(),
  ]);
  let pending = searches.get(key);
  if (!pending) {
    const request = {
      from,
      to,
      civilDate: pragueCivilTime(start).date,
      time: pragueCivilTime(start).time,
      boardingEndEpoch: Math.min(
        exact ? start : start + 120 * 60,
        pragueInstant(query.serviceDate, time) + 4320 * 60,
      ),
      horizonMinutes: Math.ceil(horizonMinutes),
      startEpoch: start,
      endEpoch: Math.min(
        end,
        pragueInstant(query.serviceDate, time) + 4320 * 60,
      ),
      maxTransfers: (query.maxTransfers ?? 3) as 0 | 1 | 2 | 3,
      modes: query.allowedModes,
    };
    pending = batch
      ? router.searchBatch(request)
      : router.search(request).then((result) => (result ? [result] : []));
    searches.set(key, pending);
    if (searches.size > 12) searches.delete(searches.keys().next().value!);
    void pending.catch(() => searches.delete(key));
  }
  return pending;
}

// A result belongs to one pinned provider and departure-hour bucket.
const complements = new WeakMap<object, string[]>();

export async function pidReachablePlaces(request: Request) {
  try {
    const query = parsePidQuery(await readBody(request));
    return await withPid(query, async (runtime) => {
      const result = await runtime.reach(
        query.fromStopId,
        pragueInstant(
          query.serviceDate,
          formatServiceMinute(query.departureFromMinutes),
        ),
        query.allowedModes,
        query.maxTransfers ?? 3,
      );
      // For well-connected origins, send the much shorter complement of the
      // published catalog. Unknown places always remain eligible for search.
      const ids = runtime.published.get(query.serviceDate);
      if (request.headers.get("X-Cedis-Reachability") === "compact" && ids) {
        if (!result.certain)
          return Response.json(
            { ok: true, certain: false, places: [] },
            { headers: noStore },
          );
        if (result.places.length > ids.length / 2) {
          let excluded = complements.get(result);
          if (!excluded) {
            const possible = new Set(result.places);
            excluded = ids.filter((id) => !possible.has(id));
            complements.set(result, excluded);
          }
          if (excluded.length < result.places.length)
            return Response.json(
              { ok: true, certain: true, excluded },
              { headers: noStore },
            );
        }
      }
      return Response.json({ ok: true, ...result }, { headers: noStore });
    });
  } catch (error) {
    if (error instanceof RequestFailure)
      return apiFailure(error.code, error.status, error.field);
    return replyUnavailable(error);
  }
}

function nextPidBoarding(
  runtime: PidRuntime,
  query: PidSearchQuery,
  offset: number,
) {
  const base = pragueInstant(
    query.serviceDate,
    formatServiceMinute(query.departureFromMinutes),
  );
  const maximum = Math.max(
    ...runtime.pinned.versions.map((v) => v.provider.getMaximumServiceSecond()),
  );
  const poles = [
    ...new Set(
      runtime.pinned.versions.flatMap((v) =>
        v.provider.resolveStop(query.fromStopId as unknown as StopGroupId),
      ),
    ),
  ];
  const windows = serviceWindows(base + offset * 60, base + 4320 * 60, maximum);
  // Checking every overlapping day costs more than finding a nearby boarding.
  // Each window's lower bound proves whether it could beat the current minimum.
  let earliest: number | undefined;
  for (const window of windows) {
    if (earliest !== undefined && window.anchor + window.start >= earliest)
      continue;
    const version = runtime.timeline.on(window.serviceDate);
    if (!version) return { certain: false } as const;
    const end = Math.min(window.end, (earliest ?? Infinity) - window.anchor);
    const second = version.provider.getFirstBoardingSecond(
      window.serviceDate,
      window.start,
      end,
      poles,
      query.allowedModes,
    );
    if (second !== undefined) earliest = window.anchor + second;
  }
  return { certain: true, departure: earliest } as const;
}

export async function searchPidJourneys(request: Request) {
  try {
    const raw = await readBody(request);
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw new RequestFailure("INVALID_REQUEST");
    const { continuation, ...fields } = raw as Record<string, unknown>;
    if (
      continuation !== undefined &&
      (typeof continuation !== "string" || continuation.length > 64)
    )
      throw new RequestFailure("INVALID_REQUEST");
    const query = parsePidQuery(fields);
    return await withPid(query, async (runtime) => {
      if (
        !runtime.pinned.versions.some(
          (v) =>
            v.provider.resolveStop(query.fromStopId as unknown as StopGroupId)
              .length,
        )
      )
        throw new RequestFailure("UNKNOWN_ORIGIN", "fromStopId");
      if (
        !runtime.pinned.versions.some(
          (v) =>
            v.provider.resolveStop(query.toStopId as unknown as StopGroupId)
              .length,
        )
      )
        throw new RequestFailure("UNKNOWN_DESTINATION", "toStopId");
      let offset = 0;
      if (continuation !== undefined) {
        const cursor = runtime.cursors.get(continuation);
        if (!cursor || cursor.key !== JSON.stringify(query))
          throw new RequestFailure("INVALID_REQUEST");
        offset = cursor.after;
      }
      const reach = await runtime
        .reach(
          query.fromStopId,
          pragueInstant(
            query.serviceDate,
            formatServiceMinute(query.departureFromMinutes),
          ),
          query.allowedModes,
          query.maxTransfers ?? 3,
        )
        .catch(() => ({ certain: false, places: [] as string[] }));
      if (reach.certain && !reach.places.includes(query.toStopId))
        return Response.json(
          {
            ok: true,
            fictional: false,
            source: pidSource,
            connections: [],
            reason: "unreachable-network",
          },
          { headers: noStore },
        );
      const exhaustionKey = JSON.stringify([query, offset]);
      if (runtime.exhausted.has(exhaustionKey))
        return Response.json(
          {
            ok: true,
            fictional: false,
            source: pidSource,
            connections: [],
            reason: "no-service-within-horizon",
          },
          { headers: noStore },
        );
      const results: Routed[] = [];
      const base = pragueInstant(
        query.serviceDate,
        formatServiceMinute(query.departureFromMinutes),
      );
      const started = performance.now();
      const limit = Math.min(query.maxResults ?? 5, 5);
      const shortWindow =
        (query.maxTransfers ?? 3) > 1 &&
        (!query.allowedModes || query.allowedModes.length >= 3);
      let extra = 0;
      while (offset < 4320 && results.length < limit) {
        // Never delay an existing useful batch to exhaust a sparse 72-hour horizon.
        if (
          results.length &&
          (++extra > 3 || performance.now() - started > 450)
        )
          break;
        const boarding = nextPidBoarding(runtime, query, offset);
        if (boarding.certain) {
          if (boarding.departure === undefined) break;
          offset =
            (boarding.departure -
              pragueInstant(
                query.serviceDate,
                formatServiceMinute(query.departureFromMinutes),
              )) /
            60;
          if (offset >= 4320) break;
        }
        if (
          results.length &&
          (!boarding.certain ||
            base + offset * 60 + 7200 >
              pragueInstant(
                runtime.pinned.versions.at(-1)!.coverage.end,
                "23:59:59",
              ))
        )
          break;
        let batch: Routed[] = [];
        if (shortWindow) {
          const near = await resolvePid(runtime, query, offset, {
            immediate: true,
            batch: true,
            near: true,
          });
          // An unseen arrival after the window cannot improve on an earlier
          // score, including all transfer, wait and walking penalties.
          const cutoff = base + offset * 60 + 45 * 60;
          for (const row of near) {
            if (journeyScore(row) > cutoff) break;
            batch.push(row);
          }
        }
        if (!batch.length)
          batch = await resolvePid(runtime, query, offset, {
            immediate: true,
            batch: true,
          });
        if (!batch.length && !results.length)
          batch = await resolvePid(runtime, query, offset, { batch: true });
        if (!batch.length && results.length) break;
        if (batch.length) {
          results.push(...batch.slice(0, limit - results.length));
          offset = (results.at(-1)!.legs[0].departure + 1 - base) / 60;
        } else offset += 120;
      }
      if (
        !results.length &&
        !runtime.timeline.at(
          pragueInstant(
            query.serviceDate,
            formatServiceMinute(query.departureFromMinutes),
          ) +
            4320 * 60,
        )
      )
        throw new RequestFailure("INVALID_SERVICE_DATE", "serviceDate", 422);
      if (!results.length) {
        runtime.exhausted.add(exhaustionKey);
        if (runtime.exhausted.size > 64)
          runtime.exhausted.delete(runtime.exhausted.values().next().value!);
      }
      let next: string | undefined;
      const connections = results.map((result) => {
        const connection = adaptJourney(result, query);
        runtime.journeys.set(JSON.stringify([query, connection.id]), result);
        if (runtime.journeys.size > 100)
          runtime.journeys.delete(runtime.journeys.keys().next().value!);
        return connection;
      });
      const last = results.at(-1);
      if (last) {
        const after =
          (last.legs[0].departure -
            pragueInstant(
              query.serviceDate,
              formatServiceMinute(query.departureFromMinutes),
            ) +
            1) /
          60;
        if (after < 4320) {
          next = randomUUID();
          runtime.cursors.set(next, { key: JSON.stringify(query), after });
          if (runtime.cursors.size > 100)
            runtime.cursors.delete(runtime.cursors.keys().next().value!);
        }
      }
      const body: PidSearchSuccess = {
        ok: true,
        fictional: false,
        source: pidSource,
        connections,
        continuation: next,
        reason: connections.length ? undefined : "no-service-within-horizon",
      };
      return Response.json(body, { headers: noStore });
    });
  } catch (error) {
    if (error instanceof RequestFailure) {
      if (
        error.field === "serviceDate" ||
        error.field === "departureFromMinutes"
      )
        return Response.json(
          {
            ok: false,
            error: {
              code: error.code,
              field: error.field,
              message:
                error.field === "serviceDate"
                  ? "Pro zvolené datum a čas nejsou dostupné úplné jízdní řády PID."
                  : "Zadejte platný čas v Praze ve formátu HH:MM.",
            },
          },
          { status: error.status, headers: noStore },
        );
      return apiFailure(error.code, error.status, error.field);
    }
    return replyUnavailable(error);
  }
}

async function pidJourneyMap(
  runtime: PidRuntime,
  result: Routed,
): Promise<PassengerMapNetwork> {
  const stops = new Map<StopId, PassengerStopFeature>();
  const lines: PassengerRouteFeature[] = [];
  for (const leg of result.legs) {
    const mode = leg.route.mode;
    if (!isPidMode(mode)) continue;
    const places = leg.calls.flatMap(({ call, location }, index) => {
      if (!location || (call.pickup === "none" && call.dropOff === "none"))
        return [];
      const resolved =
        index === 0
          ? leg.boarding
          : index === leg.calls.length - 1
            ? leg.alighting
            : location;
      const position: MapPosition = [resolved.lon, resolved.lat];
      const stop = stops.get(resolved.node);
      if (!stop)
        stops.set(resolved.node, {
          type: "Feature",
          id: resolved.node,
          geometry: { type: "Point", coordinates: position },
          properties: {
            name: resolved.name,
            modes: [mode],
            fictional: false,
            sourceId: "source:pid",
          },
        });
      else if (!stop.properties.modes.includes(mode))
        stop.properties.modes = [...stop.properties.modes, mode];
      return [
        { id: resolved.node, position, shapeDistance: call.shapeDistance },
      ];
    });
    const version = runtime.pinned.versions.find(
      ({ id }) => id === leg.timetableSnapshotId,
    );
    const shape = leg.trip.shapeId
      ? await version?.provider.getShape(leg.trip.shapeId)
      : undefined;
    const geometry = shape && clipPidShape(shape, places);
    if (!geometry) continue;
    lines.push({
      type: "Feature",
      id: leg.trip.id,
      geometry: { type: "LineString", coordinates: geometry },
      properties: {
        routeId: leg.route.id,
        mode,
        lineCode: leg.route.lineCode,
        stopIds: places.map(({ id }) => id),
        fictional: false,
        schematic: false,
        sourceId: "source:pid",
      },
    });
  }
  return {
    ok: true,
    fictional: false,
    schematic: false,
    source: pidSource,
    stops: featureCollection([...stops.values()]),
    routes: featureCollection(lines),
    omittedRoutes: result.legs.length - lines.length,
    omittedStops: 0,
  };
}

export async function resolvePidJourney(query: PidSearchQuery, id: string) {
  try {
    return await withPid(query, async (runtime) => {
      let result = runtime.journeys.get(JSON.stringify([query, id]));
      if (!result) {
        const epoch = /^journey:pid-[a-f0-9]{32}-(\d+)$/.exec(id)?.[1];
        if (epoch) {
          const offset =
            (Number(epoch) -
              pragueInstant(
                query.serviceDate,
                formatServiceMinute(query.departureFromMinutes),
              )) /
            60;
          if (offset >= 0 && offset < 4320) {
            const immediate = await resolvePid(runtime, query, offset, {
              immediate: true,
              exact: true,
            });
            result = immediate.find(
              (candidate) => adaptJourney(candidate, query).id === id,
            );
            if (!result) {
              const wider = await resolvePid(runtime, query, offset, {
                exact: true,
              });
              result = wider.find(
                (candidate) => adaptJourney(candidate, query).id === id,
              );
            }
          }
        } else result = (await resolvePid(runtime, query))[0];
      }
      const connection = result && adaptJourney(result, query);
      if (!result || connection?.id !== id)
        return { status: "expired", query } as const;
      return {
        status: "ready",
        query,
        connection,
        stops: Object.entries(connection.stopNames).map(([id, name]) => ({
          id: id as StopId,
          name,
        })),
        network: await pidJourneyMap(runtime, result),
      } as const;
    });
  } catch (error) {
    return {
      status: error instanceof RequestFailure ? "expired" : "unavailable",
      query,
    } as const;
  }
}

async function readPidBoard(
  { pinned, timeline }: PidRuntime,
  stop?: string,
  now: BoardClock = pragueCivilTime(Math.floor(Date.now() / 1000)),
) {
  const version = pinned.versions.at(-1)!;
  const stops = passengerPlaces(version, now.date);
  const selected = validPidPlace(stop)
    ? stops.find(({ id }) => id === stop)
    : undefined;
  const base = { stops, selected, date: now.date, time: now.time };
  if (!selected) return { ...base, status: "ready", rows: [] } as const;
  const found = version.provider.resolveStop(
    selected.id as unknown as StopGroupId,
  );
  const calls = await version.provider
    .getCivilDepartures(
      selected.id as unknown as StopGroupId,
      now.date,
      now.time,
      30,
      "earlier",
      true,
    )
    .catch(() => undefined);
  if (!calls) return { ...base, status: "incomplete", rows: [] } as const;
  const rows: (ScheduledPidDeparture & { call: (typeof calls)[number] })[] = [];
  for (const call of calls) {
    const effective = timeline.at(call.departureEpochSecond);
    if (
      !found.includes(call.stopId) ||
      effective?.id !== version.id ||
      !version.provider.isPassengerCallAvailable(
        call.stopId,
        pragueCivilTime(call.departureEpochSecond).date,
      )
    )
      continue;
    const service = await version.provider.getRouteById(call.routeId);
    if (!service || !isPidMode(service.mode)) continue;
    rows.push({
      id: departureReference(
        "pid",
        version.id,
        call.tripId,
        call.serviceDate,
        call.sequence,
        call.stopId,
      ),
      call,
      routeId: call.routeId,
      line: service.lineCode,
      mode: service.mode,
      time: civilMinute(call.departureEpochSecond, now.date),
      destination: call.headsign ?? service.name ?? "Směr neuveden",
      platform: (await version.provider.getStopById(call.stopId))?.platform,
      requestStop: call.pickup === "coordinate",
    });
  }
  return { ...base, status: "ready", rows } as const;
}

export const resolvePidTrip: TripResolver = async (context, reference) => {
  if (context.network !== "pid" || !validPidPlace(context.stop)) return;
  return withPid(context.date, async (runtime) => {
    const board = await readPidBoard(runtime, context.stop, context);
    const row = board.rows.find((item) => item.id === reference);
    if (!row) return;
    return pidTripDetail(
      runtime.pinned.versions.at(-1)!.provider,
      row.call,
      board.date,
      reference,
    );
  });
};

export async function getPidDepartureBoard(stop?: string, clock?: BoardClock) {
  try {
    return await withPid(clock?.date, (runtime) =>
      readPidBoard(runtime, stop, clock),
    );
  } catch (error) {
    return {
      status:
        error instanceof PidUnavailable && error.message === "stale"
          ? "stale"
          : "unavailable",
    } as const;
  }
}
