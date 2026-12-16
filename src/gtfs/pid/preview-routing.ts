import type { ServiceDate, StopId } from "../../transport/model";
import type {
  NetworkStopTime,
  NetworkMode,
  StopGroupId,
} from "../../transport/network";
import { validServiceDate } from "../schema.ts";
import { metres, type PidNormalization } from "./normalize.ts";
import {
  searchPassengerTimetable,
  type PassengerJourney,
  type PassengerQuery,
  type PassengerSearchTimetable,
} from "./passenger-routing.ts";
import { openPidVersionSet } from "./passenger-snapshots.ts";
import type { ScheduledTrip } from "./routing-probe.ts";
import {
  pragueCivilTime,
  pragueInstant,
  serviceWindows,
} from "./service-time.ts";
import { createTransferIndex, type TransferEndpoint } from "./transfers.ts";
import { buildWalkingLinks, type StreetEvidence } from "./walking.ts";
import type { PidPassengerProvider } from "./PidPassengerProvider.ts";
import { narrowWindow } from "./indexed-window.ts";
import type { PrecomputedPidWalkingGraph } from "./walking-graph.ts";

type OpenVersion = Awaited<
  ReturnType<typeof openPidVersionSet>
>["versions"][number];
export type PreviewVersion = Pick<
  OpenVersion,
  "id" | "coverage" | "pathways"
> & {
  readonly provider: Pick<
    OpenVersion["provider"],
    | "getPassengerNormalization"
    | "getRoutes"
    | "getTransferRules"
    | "isPassengerCallAvailable"
    | "getMaximumServiceSecond"
    | "getTripsInServiceWindow"
    | "resolveStop"
  > &
    Partial<
      Pick<PidPassengerProvider, "searchTable" | "activeTrips" | "indexedTrips">
    >;
};

export interface PidVersionedStop {
  readonly node: StopId;
  readonly snapshotId: string;
  readonly stopId: StopId;
  readonly place: StopGroupId;
  readonly name: string;
  readonly platform?: string;
  readonly pole: string;
  readonly lat: number;
  readonly lon: number;
}

export function unchangedPhysicalPole(
  a: PidVersionedStop,
  b: PidVersionedStop,
) {
  return (
    a.place === b.place &&
    a.pole === b.pole &&
    a.platform === b.platform &&
    metres(a, b) <= 5
  );
}

export function createPidVersionTimeline<
  T extends { coverage: { start: ServiceDate; end: ServiceDate } },
>(versions: readonly T[]) {
  const ordered = [...versions].sort((a, b) =>
    a.coverage.start.localeCompare(b.coverage.start),
  );
  const intervals = ordered.map((version, index) => {
    const next = ordered[index + 1];
    const end = new Date(
      Date.parse(version.coverage.end + "T00:00:00Z") + 86_400_000,
    )
      .toISOString()
      .slice(0, 10);
    return {
      version,
      startsAt: pragueInstant(version.coverage.start, "00:00"),
      expiresAt: pragueInstant(
        next && next.coverage.start < end ? next.coverage.start : end,
        "00:00",
      ),
    };
  });
  return {
    at(time: number) {
      return intervals.find(
        ({ startsAt, expiresAt }) => startsAt <= time && time < expiresAt,
      )?.version;
    },
    on(date: ServiceDate) {
      return [...ordered]
        .reverse()
        .find(({ coverage }) => coverage.start <= date && date <= coverage.end);
    },
  };
}

function positionsOf(
  version: Pick<PreviewVersion, "id">,
  normalization: PidNormalization,
) {
  const output = new Map<StopId, PidVersionedStop>();
  for (const [place, stopIds] of normalization.byPlace) {
    for (const stopId of stopIds) {
      const match = normalization.matches.get(stopId);
      const stop = normalization.evidence.get(stopId)?.stop;
      if (
        !stop ||
        stop.latitude === null ||
        stop.longitude === null ||
        (match?.state !== "exact" && match?.state !== "confident")
      )
        continue;
      const { pole, place: catalogPlace } = match.candidate;
      output.set(stopId, {
        node: `stop:pid:version:${version.id}:${stopId}`,
        snapshotId: version.id,
        stopId,
        name: catalogPlace.uniqueName,
        place,
        pole: pole.id,
        platform: pole.platform ?? stop.platform,
        lat: stop.latitude,
        lon: stop.longitude,
      });
    }
  }
  return output;
}

interface VersionedCallContext {
  readonly id: string;
  readonly positions: ReadonlyMap<StopId, PidVersionedStop>;
  isAvailable(id: StopId, date: ServiceDate): boolean;
}

export function resolveVersionedStop(
  stop: StopId,
  serviceDate: ServiceDate,
  civilDate: ServiceDate,
  source: VersionedCallContext,
  effective: VersionedCallContext,
) {
  if (!source.isAvailable(stop, serviceDate)) return;
  const from = source.positions.get(stop);
  if (!from) return;
  if (source.id === effective.id)
    return effective.isAvailable(stop, civilDate) ? from : undefined;
  // Across a publication, an older trip can use the newer label only if the
  // exact timetable ID still identifies the same stable physical boarding point.
  const next = effective.positions.get(stop);
  return next &&
    effective.isAvailable(stop, civilDate) &&
    unchangedPhysicalPole(from, next)
    ? next
    : undefined;
}

export async function createPidPreviewRouter(
  versions: readonly PreviewVersion[],
  street: readonly StreetEvidence[] = [],
  walkingGraphs: ReadonlyMap<string, PrecomputedPidWalkingGraph> = new Map(),
) {
  if (!versions.length) throw new Error("No PID snapshots to route");
  const contexts = await Promise.all(
    versions.map(async (version) => {
      const normalization = version.provider.getPassengerNormalization();
      return {
        ...version,
        normalization,
        positions: positionsOf(version, normalization),
        routes: new Map(
          (await version.provider.getRoutes()).map((route) => [
            route.id,
            route,
          ]),
        ),
        rules: await version.provider.getTransferRules(),
        isAvailable: (id: StopId, date: ServiceDate) =>
          version.provider.isPassengerCallAvailable(id, date),
      };
    }),
  );
  const timeline = createPidVersionTimeline(contexts);
  const knownNodes = new Map(
    contexts.flatMap((row) =>
      [...row.positions.values()].map(
        (position) => [position.node, position] as const,
      ),
    ),
  );
  const byVersion = new Map(contexts.map((row) => [row.id, row]));
  const maximum = Math.max(
    ...contexts.map(({ provider }) => provider.getMaximumServiceSecond()),
  );
  type Context = (typeof contexts)[number];

  type Index = ReturnType<typeof createTransferIndex>;
  const scopedIndexes = new Map<string, Map<string, Index>>();
  const precomputed = new Map<string, Index>();
  function transfersOn(firstCivil: ServiceDate, lastCivil: ServiceDate) {
    const key = firstCivil + "/" + lastCivil;
    const existing = scopedIndexes.get(key);
    if (existing) return existing;
    // Walking evidence must remain valid for the whole civil window.
    const scopedStreet = street.filter(
      ({ checkedAt, validThrough }) =>
        checkedAt <= firstCivil && validThrough >= lastCivil,
    );
    const indexes = new Map(
      contexts.map((row) => {
        const graph = walkingGraphs.get(row.id);
        const first =
          firstCivil < row.coverage.start ? row.coverage.start : firstCivil;
        const last =
          lastCivil > row.coverage.end ? row.coverage.end : lastCivil;
        const walking =
          graph && first >= graph.validFrom && last <= graph.validThrough
            ? graph.index
            : buildWalkingLinks(
                row.normalization,
                row.pathways,
                scopedStreet,
                first,
              );
        let index =
          walking === graph?.index ? precomputed.get(row.id) : undefined;
        if (!index) {
          index = createTransferIndex(row.normalization, row.rules, walking);
          if (walking === graph?.index) precomputed.set(row.id, index);
        }
        return [row.id, index] as const;
      }),
    );
    if (scopedIndexes.size === 4)
      scopedIndexes.delete(scopedIndexes.keys().next().value!);
    scopedIndexes.set(key, indexes);
    return indexes;
  }

  // Share aligned, immutable timetable projections across searches and pages.
  // Use a call-count budget because a dense Prague projection is much larger
  // than a direct query at a rural stop.
  const projections = new Map<
    string,
    { trips: readonly ScheduledTrip["trip"][]; calls: number }
  >();
  const callBudget = 220_000;
  let retainedCalls = 0;
  async function tripsFor(
    context: Context,
    window: ReturnType<typeof serviceWindows>[number],
    modes: readonly NetworkMode[] | undefined,
    boardAt: readonly StopId[] | undefined,
  ) {
    const bucket = 10 * 60;
    const start = Math.floor(window.start / bucket) * bucket;
    const end = Math.min(maximum, Math.ceil(window.end / bucket) * bucket);
    const key = JSON.stringify([
      context.id,
      window.serviceDate,
      start,
      end,
      modes?.slice().sort(),
      boardAt?.slice().sort(),
    ]);
    let cached = projections.get(key);
    if (!cached) {
      const trips = await context.provider.getTripsInServiceWindow(
        window.serviceDate,
        start,
        end,
        modes,
        { includeDriverCoordination: true, boardAt },
      );
      cached = {
        trips,
        calls: trips.reduce((sum, trip) => sum + trip.stopTimes.length, 0),
      };
    }
    const stored = projections.get(key);
    if (stored) {
      projections.delete(key);
      projections.set(key, stored);
      cached = stored;
    } else if (cached.calls <= callBudget) {
      projections.set(key, cached);
      retainedCalls += cached.calls;
      while (retainedCalls > callBudget || projections.size > 12) {
        const oldest = projections.keys().next().value!;
        retainedCalls -= projections.get(oldest)!.calls;
        projections.delete(oldest);
      }
    }
    if (window.start === start && window.end === end) return cached.trips;
    const origin = boardAt && new Set(boardAt);
    return cached.trips.filter((trip) =>
      trip.stopTimes.some(
        (call) =>
          (call.pickup === "regular" || call.pickup === "coordinate") &&
          call.departureSeconds !== null &&
          call.departureSeconds >= window.start &&
          call.departureSeconds <= window.end &&
          (!origin || origin.has(call.stopId)),
      ),
    );
  }

  async function findJourneys(query: PassengerQuery, limit: number) {
    if (
      !validServiceDate(query.civilDate) ||
      !Number.isInteger(query.horizonMinutes) ||
      query.horizonMinutes < 1 ||
      query.horizonMinutes > 4320
    )
      throw new Error("Invalid PID preview search window");
    const start =
      query.startEpoch ??
      pragueInstant(query.civilDate, query.time, query.occurrence);
    const end = Math.min(
      start + query.horizonMinutes * 60,
      query.endEpoch ?? Infinity,
    );
    if (!timeline.at(start) || !timeline.at(end))
      throw new Error(
        "No PID paired catalogs cover the complete civil query window",
      );
    const windows = serviceWindows(start, end, maximum);
    // A previous-day vehicle can board in the new civil catalog. Use the
    // union of origin poles across pinned catalogs for the direct-trip filter.
    const directOrigin =
      query.maxTransfers === 0
        ? [
            ...new Set(
              contexts.flatMap((row) => row.provider.resolveStop(query.from)),
            ),
          ]
        : undefined;
    const sourceByTrip = new Map<ScheduledTrip, Context>();
    const timetable: ScheduledTrip[] = [];
    const indexes = transfersOn(
      pragueCivilTime(start).date,
      pragueCivilTime(end).date,
    );
    const current = timeline.at(start)!;
    const provider = current.provider;
    // Keep the original cross-catalog resolver when a previous service day or
    // any part of the window can refer to a different physical pole.
    const limits = new Map<ScheduledTrip, Int32Array>();
    const corridor =
      provider.searchTable &&
      provider.activeTrips &&
      provider.indexedTrips &&
      timeline.at(end) === current &&
      windows.every((w) => timeline.on(w.serviceDate) === current)
        ? narrowWindow(
            provider.searchTable,
            indexes.get(current.id)!,
            windows,
            (date) => provider.activeTrips!(date),
            provider.resolveStop(query.from),
            provider.resolveStop(query.to),
            query.modes ?? query.legModes,
            query.maxTransfers + 1,
            query.boardingEndEpoch ?? end,
            end,
          )
        : undefined;
    if (corridor?.bound(start) === Infinity) return [];
    for (const [day, window] of windows.entries()) {
      const context = timeline.on(window.serviceDate);
      if (!context)
        throw new Error(
          "No qualified PID pair covers overlapping service date " +
            window.serviceDate,
        );
      const trips = corridor
        ? provider.indexedTrips!(window.serviceDate, [
            ...corridor.trips[day].keys(),
          ])
        : await tripsFor(
            context,
            window,
            query.modes ?? query.legModes,
            directOrigin,
          );
      for (const trip of trips) {
        const route = context.routes.get(trip.routeId);
        if (
          !route ||
          (query.busService && route.busService !== query.busService)
        )
          continue;
        const scheduled = { trip, route, anchor: window.anchor };
        sourceByTrip.set(scheduled, context);
        timetable.push(scheduled);
        if (corridor)
          limits.set(scheduled, corridor.trips[day].get(trip.externalId)!);
      }
    }

    const translate = (
      endpoint: TransferEndpoint,
      stop: PidVersionedStop,
    ): TransferEndpoint => ({ ...endpoint, stopId: stop.stopId });

    const transferIndex = {
      destinations(from: TransferEndpoint) {
        const stops = new Set<StopId>();
        const pos = knownNodes.get(from.stopId);
        if (!pos) return stops;
        const version = byVersion.get(pos.snapshotId)!;
        for (const target of indexes
          .get(version.id)!
          .destinations(translate(from, pos))) {
          const node = version.positions.get(target)?.node;
          if (node) stops.add(node);
        }
        // Never carry a distinct-pole walking link across a version boundary.
        for (const other of contexts) {
          if (other === version) continue;
          const same = other.positions.get(pos.stopId);
          if (same && unchangedPhysicalPole(pos, same)) stops.add(same.node);
        }
        return stops;
      },
      match(from: TransferEndpoint, to: TransferEndpoint) {
        const a = knownNodes.get(from.stopId);
        const b = knownNodes.get(to.stopId);
        if (!a || !b) return;
        const incoming = indexes.get(a.snapshotId)!;
        const change = incoming.match(translate(from, a), translate(to, b));
        if (a.snapshotId === b.snapshotId) return change;
        if (a.stopId !== b.stopId || !unchangedPhysicalPole(a, b) || !change)
          return;
        const newer = indexes
          .get(b.snapshotId)!
          .match(translate(from, a), translate(to, b));
        if (!newer) return;
        // A redirection or prohibition in either pair invalidates the connection.
        return {
          kind: "same-stop" as const,
          minimumSeconds: Math.max(
            120,
            change.minimumSeconds,
            newer.minimumSeconds,
          ),
        };
      },
    };

    const midnights = new Map<ServiceDate, { start: number; end: number }>();
    for (const window of windows) {
      const next = new Date(
        Date.parse(window.serviceDate + "T00:00:00Z") + 86_400_000,
      )
        .toISOString()
        .slice(0, 10);
      midnights.set(window.serviceDate, {
        start: pragueInstant(window.serviceDate, "00:00"),
        end: pragueInstant(next, "00:00"),
      });
    }
    function refs(
      call: NetworkStopTime,
      scheduled: ScheduledTrip,
      epochSecond: number,
    ) {
      const original = sourceByTrip.get(scheduled);
      const effective = timeline.at(epochSecond);
      if (!original || !effective) return;
      const bounds = midnights.get(scheduled.trip.serviceDate);
      const civilDate =
        bounds && epochSecond >= bounds.start && epochSecond < bounds.end
          ? scheduled.trip.serviceDate
          : pragueCivilTime(epochSecond).date;
      return resolveVersionedStop(
        call.stopId,
        scheduled.trip.serviceDate,
        civilDate,
        original,
        effective,
      );
    }
    function endpoints(id: StopGroupId | StopId) {
      return contexts.flatMap((row) =>
        row.provider.resolveStop(id).flatMap((stop) => {
          const position = row.positions.get(stop);
          return position ? [position.node] : [];
        }),
      );
    }

    const blockedContinuations = new Map<ScheduledTrip, number[]>();
    function rideIsSupported(
      scheduled: ScheduledTrip,
      board: number,
      alight: number,
    ) {
      let prefixes = blockedContinuations.get(scheduled);
      if (!prefixes) {
        let blocked = 0;
        const original = sourceByTrip.get(scheduled);
        const bounds = midnights.get(scheduled.trip.serviceDate);
        prefixes = scheduled.trip.stopTimes.map((call) => {
          if (call.pickup === "none" && call.dropOff === "none") return blocked;
          const supported = (second: number | null) => {
            if (second === null) return true;
            const time = scheduled.anchor + second;
            return (
              (bounds &&
                time >= bounds.start &&
                time < bounds.end &&
                timeline.at(time) === original) ||
              refs(call, scheduled, time)
            );
          };
          if (
            !supported(call.arrivalSeconds) ||
            (call.departureSeconds !== call.arrivalSeconds &&
              !supported(call.departureSeconds))
          )
            blocked++;
          return blocked;
        });
        blockedContinuations.set(scheduled, prefixes);
      }
      return prefixes[alight - 1] === prefixes[board];
    }
    const prepared: PassengerSearchTimetable = {
      start,
      end,
      timetable,
      limits: corridor ? limits : undefined,
      finish: corridor?.finish,
      bound: corridor?.bound,
    };
    const alternatives: PassengerJourney[] = [];
    const journey = searchPassengerTimetable(
      prepared,
      contexts[0].normalization,
      transferIndex,
      endpoints(query.from),
      endpoints(query.to),
      () => false,
      query,
      refs,
      rideIsSupported,
      true,
      limit > 1 ? { limit, alternatives } : undefined,
    );
    if (!journey) return [];
    return [journey, ...alternatives].map((journey) => ({
      ...journey,
      legs: journey.legs.map((leg) => {
        const timetable = timeline.on(leg.trip.serviceDate)!;
        const scheduled = {
          trip: leg.trip,
          route: leg.route,
          anchor: leg.anchor,
        };
        sourceByTrip.set(scheduled, timetable);
        return {
          ...leg,
          timetableSnapshotId: timetable.id,
          boarding: knownNodes.get(leg.boardNode)!,
          alighting: knownNodes.get(leg.alightNode)!,
          requestStop: {
            boarding: leg.trip.stopTimes[leg.board].pickup === "coordinate",
            alighting: leg.trip.stopTimes[leg.alight].dropOff === "coordinate",
          },
          calls: leg.trip.stopTimes
            .slice(leg.board, leg.alight + 1)
            .map((call, index, calls) => {
              const seconds =
                index === 0
                  ? call.departureSeconds
                  : index === calls.length - 1
                    ? call.arrivalSeconds
                    : (call.arrivalSeconds ?? call.departureSeconds);
              const arrivalLocation =
                call.arrivalSeconds === null
                  ? undefined
                  : refs(call, scheduled, leg.anchor + call.arrivalSeconds);
              const departureLocation =
                call.departureSeconds === null
                  ? undefined
                  : call.departureSeconds === call.arrivalSeconds
                    ? arrivalLocation
                    : refs(call, scheduled, leg.anchor + call.departureSeconds);
              return {
                call,
                arrivalLocation,
                departureLocation,
                location:
                  seconds === call.arrivalSeconds
                    ? arrivalLocation
                    : departureLocation,
              };
            }),
        };
      }),
    }));
  }
  return {
    async search(query: PassengerQuery) {
      return (await findJourneys(query, 1))[0];
    },
    searchBatch(query: PassengerQuery) {
      return findJourneys(query, 5);
    },
  };
}
