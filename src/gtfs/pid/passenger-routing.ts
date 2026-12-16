import { validServiceDate } from "../schema.ts";
import { pragueInstant, serviceWindows } from "./service-time.ts";
import type { ServiceDate, StopId } from "../../transport/model";
import type {
  NetworkMode,
  NetworkStopTime,
  StopGroupId,
} from "../../transport/network";
import type { PidPassengerProvider } from "./PidPassengerProvider.ts";
import type { PidNormalization } from "./normalize.ts";
import {
  preparePidProbe,
  type PidProbeQuery,
  type RoutingLeg,
  type ScheduledTrip,
} from "./routing-probe.ts";
import type { ScheduledTransfer, TransferIndex } from "./transfers.ts";

export interface PassengerQuery extends Omit<PidProbeQuery, "maxTransfers"> {
  readonly maxTransfers: 0 | 1 | 2 | 3;
  readonly boardingEndEpoch?: number;
  readonly startEpoch?: number;
  readonly endEpoch?: number;
  readonly minTransfers?: 0 | 1 | 2 | 3;
  readonly legModes?: readonly NetworkMode[];
  readonly requireWalkingTransfers?: boolean;
}

export interface PassengerJourney {
  readonly legs: readonly PassengerLeg[];
  readonly transfers: readonly ScheduledTransfer[];
  readonly walkingSeconds: number;
  readonly waitingSeconds: number;
}

export interface PassengerPosition {
  readonly node: StopId;
  readonly place: StopGroupId;
}

interface PassengerLeg extends RoutingLeg {
  readonly boardNode: StopId;
  readonly alightNode: StopId;
}

export type PassengerCallResolver = (
  call: NetworkStopTime,
  trip: ScheduledTrip,
  epochSecond: number,
) => PassengerPosition | undefined;

export type PassengerSearchTimetable = {
  start: number;
  end: number;
  timetable: readonly ScheduledTrip[];
  limits?: ReadonlyMap<ScheduledTrip, Int32Array>;
  finish?: (round: number, stop: StopId, arrival: number) => number;
  bound?: (time: number) => number;
};
type Board = {
  trip: ScheduledTrip;
  index: number;
  departure: number;
  position: PassengerPosition;
};
type Label = {
  journey: PassengerJourney;
  visited: Set<string>;
  signature?: string;
};
const maxTransferWaitSeconds = 45 * 60;
type CallAvailable = (stop: StopId, date: ServiceDate) => boolean;
const tripKey = ({ trip }: ScheduledTrip) => trip.serviceDate + "/" + trip.id;
const empty: PassengerJourney = {
  legs: [],
  transfers: [],
  walkingSeconds: 0,
  waitingSeconds: 0,
};
const lastLeg = (journey: PassengerJourney) => journey.legs.at(-1)!;

function score(journey: PassengerJourney) {
  // Penalize connections modestly so a slightly earlier arrival is not worth multiple extra changes.
  return (
    lastLeg(journey).arrival +
    (journey.legs.length - 1) * 120 +
    Math.floor(journey.walkingSeconds / 2) +
    Math.floor(journey.waitingSeconds / 10)
  );
}

export { score as journeyScore };

function compare(a: PassengerJourney, b: PassengerJourney) {
  return (
    score(a) - score(b) ||
    a.legs.length - b.legs.length ||
    lastLeg(a).arrival - lastLeg(b).arrival ||
    b.legs[0].departure - a.legs[0].departure
  );
}

function firstDeparture(entries: readonly Board[], time: number) {
  let low = 0;
  let high = entries.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (entries[mid].departure < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

export function searchPassengerTimetable(
  prepared: PassengerSearchTimetable,
  network: PidNormalization,
  transfers: TransferIndex,
  origin: readonly StopId[],
  destination: readonly StopId[],
  available: CallAvailable,
  options: Pick<
    PassengerQuery,
    | "boardingEndEpoch"
    | "maxTransfers"
    | "minTransfers"
    | "legModes"
    | "requireModeChange"
    | "requireWalkingTransfers"
  >,
  resolveCall?: PassengerCallResolver,
  canRide?: (trip: ScheduledTrip, board: number, alight: number) => boolean,
  allowRequestStops = false,
  batch?: { limit: number; alternatives: PassengerJourney[] },
): PassengerJourney | undefined {
  const maxLegs = options.maxTransfers + 1;
  if (!Number.isInteger(maxLegs) || maxLegs < 1 || maxLegs > 4)
    throw new Error("Expected up to four transit legs");
  const places = new Map<StopId, StopGroupId>();
  if (!resolveCall)
    for (const [place, ids] of network.byPlace)
      for (const id of ids) places.set(id, place);
  const destinationIds = new Set(destination);
  const from = new Set(origin);
  if (
    !from.size ||
    !destinationIds.size ||
    [...destinationIds].some((id) => from.has(id))
  )
    return;
  const canUse = (permission: NetworkStopTime["pickup"]) =>
    permission === "regular" ||
    (allowRequestStops && permission === "coordinate");
  const departures = new Map<StopId, Board[]>();
  const terminal = new Map<ScheduledTrip, Map<number, PassengerPosition>>();
  const placeByNode = new Map<StopId, StopGroupId>();
  const servesDestination = new Set<ScheduledTrip>();
  const sourceByTrip = new Map<ScheduledTrip["trip"], ScheduledTrip>();
  const resolve: PassengerCallResolver =
    resolveCall ??
    ((call, trip) => {
      const place = places.get(call.stopId);
      return place && available(call.stopId, trip.trip.serviceDate)
        ? { node: call.stopId, place }
        : undefined;
    });

  for (const scheduled of prepared.timetable) {
    if (scheduled.route.mode === "rail") continue;
    const alightable = new Map<number, PassengerPosition>();
    for (const [index, call] of scheduled.trip.stopTimes.entries()) {
      if (
        canUse(call.dropOff) &&
        call.arrivalSeconds !== null &&
        scheduled.anchor + call.arrivalSeconds <= prepared.end
      ) {
        const alighting = resolve(
          call,
          scheduled,
          scheduled.anchor + call.arrivalSeconds,
        );
        if (alighting) {
          alightable.set(index, alighting);
          placeByNode.set(alighting.node, alighting.place);
          if (destinationIds.has(alighting.node))
            servesDestination.add(scheduled);
        }
      }
      if (!canUse(call.pickup) || call.departureSeconds === null) continue;
      const departure = scheduled.anchor + call.departureSeconds;
      if (departure < prepared.start || departure > prepared.end) continue;
      const position = resolve(call, scheduled, departure);
      if (!position) continue;
      const rows = departures.get(position.node) ?? [];
      rows.push({ trip: scheduled, index, departure, position });
      departures.set(position.node, rows);
    }
    terminal.set(scheduled, alightable);
    sourceByTrip.set(scheduled.trip, scheduled);
  }
  for (const rows of departures.values())
    rows.sort((a, b) => a.departure - b.departure);

  const destinationsByTrip = new Map<
    ScheduledTrip["trip"],
    Map<StopId, ReadonlySet<StopId>>
  >();
  function transferDestinations(trip: ScheduledTrip, stopId: StopId) {
    let stops = destinationsByTrip.get(trip.trip);
    if (!stops) destinationsByTrip.set(trip.trip, (stops = new Map()));
    let destinations = stops.get(stopId);
    if (!destinations) {
      destinations = transfers.destinations({
        stopId,
        routeId: trip.route.id,
        tripId: trip.trip.id,
      });
      stops.set(stopId, destinations);
    }
    return destinations;
  }

  // Work backwards over the projected timetable. This deliberately ignores
  // minimum change times, ride continuity and visited places. A negative is
  // conclusive, while every surviving candidate still needs the forward checks.
  const usefulAlights: Map<ScheduledTrip, Set<number>>[] = [];
  const lastUsefulAlight: Map<ScheduledTrip, number>[] = [];
  if (maxLegs >= 3 && !prepared.limits) {
    let reachableDepartures: ReadonlyMap<StopId, readonly Board[]> | undefined;
    for (let remaining = 1; remaining < maxLegs; remaining++) {
      const useful = new Map<ScheduledTrip, Set<number>>();
      const last = new Map<ScheduledTrip, number>();
      for (const [trip, calls] of terminal) {
        for (const [index, position] of calls) {
          if (index === 0) continue;
          let possible = destinationIds.has(position.node);
          if (!possible && reachableDepartures) {
            const arrival =
              trip.anchor + trip.trip.stopTimes[index].arrivalSeconds!;
            for (const stop of transferDestinations(trip, position.node)) {
              const rows = reachableDepartures.get(stop);
              const next = rows?.[firstDeparture(rows, arrival)];
              if (next && next.departure <= arrival + maxTransferWaitSeconds) {
                possible = true;
                break;
              }
            }
          }
          if (!possible) continue;
          let indices = useful.get(trip);
          if (!indices) useful.set(trip, (indices = new Set()));
          indices.add(index);
          last.set(trip, index);
        }
      }
      usefulAlights[remaining] = useful;
      lastUsefulAlight[remaining] = last;
      if (remaining + 1 < maxLegs) {
        const next = new Map<StopId, Board[]>();
        for (const [stop, rows] of departures) {
          const eligible = rows.filter(
            (row) => row.index < (last.get(row.trip) ?? -1),
          );
          if (eligible.length) next.set(stop, eligible);
        }
        reachableDepartures = next;
      }
    }
  }

  function findBest(earliest: number, deadline?: number) {
    const lower = prepared.bound?.(earliest) ?? 0;
    if (lower === Infinity) return;
    // Search near the admissible score first. If that path relied on an
    // impossible transfer, retry without a ceiling. Never reject on a budget.
    if (lower) {
      for (const slack of [240, 900]) {
        const quick = scan(earliest, lower + slack, deadline);
        if (quick) return quick;
        if (deadline !== undefined && performance.now() >= deadline) return;
      }
    }
    return scan(earliest, Infinity, deadline);
  }

  function scan(earliest: number, ceiling: number, deadline?: number) {
    let checks = 0;
    let expired = false;
    function pastDeadline() {
      if (deadline === undefined) return false;
      if ((checks++ & 63) === 0 && performance.now() >= deadline)
        expired = true;
      return expired;
    }
    let best: PassengerJourney | undefined;
    let frontier: Label[] = [];
    for (let round = 0; round < maxLegs; round++) {
      const next = new Map<string, Label[]>();
      const allowedMode = options.legModes?.[round];
      const finalLeg = round + 1 === maxLegs;

      function board(
        item: Board,
        preceding: Label,
        transfer?: ScheduledTransfer,
      ) {
        if (pastDeadline()) return;
        const limit = prepared.limits?.get(item.trip)?.[round] ?? Infinity;
        if (item.index >= limit) return;
        if (allowedMode && item.trip.route.mode !== allowedMode) return;
        if (finalLeg && !servesDestination.has(item.trip)) return;
        const prior = preceding.journey;
        const originPlace = item.position.place;
        if (prior.legs.some((leg) => tripKey(leg) === tripKey(item.trip)))
          return;
        if (
          preceding.visited.has(originPlace) &&
          prior.legs.length &&
          placeByNode.get(lastLeg(prior).alightNode) !== originPlace
        )
          return;
        const previous = prior.legs.at(-1);
        const oldTrip =
          previous?.route.id === item.trip.route.id
            ? sourceByTrip.get(previous.trip)
            : undefined;
        const walked = transfer?.walk?.seconds ?? 0;
        const wait = prior.legs.length
          ? item.departure - lastLeg(prior).arrival - walked
          : 0;
        const penalty =
          round * 120 +
          Math.floor((prior.walkingSeconds + walked) / 2) +
          Math.floor((prior.waitingSeconds + wait) / 10);
        if (item.departure + penalty > (best ? score(best) : ceiling)) return;
        const visited = new Set(preceding.visited);
        visited.add(originPlace);
        const traversed = new Set(visited);

        for (const [alight, position] of terminal.get(item.trip) ?? []) {
          if (alight > limit) break;
          if (alight <= item.index) continue;
          if (canRide && !canRide(item.trip, item.index, alight)) break;
          const call = item.trip.trip.stopTimes[alight];
          const place = position.place;
          const arrival = item.trip.anchor + call.arrivalSeconds!;
          if (arrival < item.departure) continue;
          // A change to the same line is useful only if staying on board would
          // not reach this exact platform at least as early.
          if (previous && oldTrip) {
            const canStayOn = [...terminal.get(oldTrip)!].some(
              ([index, earlier]) =>
                index > previous.alight &&
                earlier.node === position.node &&
                previous.anchor +
                  previous.trip.stopTimes[index].arrivalSeconds! <=
                  arrival &&
                (!canRide || canRide(oldTrip, previous.board, index)),
            );
            if (canStayOn) continue;
          }
          if (best && arrival > score(best)) break;
          if (visited.has(place)) {
            // A transfer must not send the passenger back through a place
            // they already boarded or changed at earlier in this journey.
            if (resolveCall && prior.legs.length && place !== originPlace)
              break;
            continue;
          }
          if (finalLeg && !destinationIds.has(position.node)) continue;
          traversed.add(place);
          if (prepared.finish) {
            const optimistic = prepared.finish(round, call.stopId, arrival);
            if (
              optimistic === Infinity ||
              optimistic + penalty > (best ? score(best) : ceiling)
            )
              continue;
          }
          const remaining = maxLegs - round;
          if (
            usefulAlights[remaining] &&
            !usefulAlights[remaining].get(item.trip)?.has(alight)
          )
            continue;
          const leg = {
            ...item.trip,
            board: item.index,
            alight,
            boardNode: item.position.node,
            alightNode: position.node,
            departure: item.departure,
            arrival,
          };

          const journey: PassengerJourney = {
            legs: [...prior.legs, leg],
            transfers: transfer ? [...prior.transfers, transfer] : [],
            walkingSeconds: prior.walkingSeconds + walked,
            waitingSeconds: prior.waitingSeconds + wait,
          };
          if (destinationIds.has(position.node)) {
            const changed = journey.legs.some(
              (row) => row.route.mode !== journey.legs[0].route.mode,
            );
            if (
              round >= (options.minTransfers ?? 0) &&
              (!options.legModes ||
                journey.legs.length === options.legModes.length) &&
              (!options.requireModeChange || changed) &&
              (!best || compare(journey, best) < 0)
            )
              best = journey;
            continue;
          }
          if (round + 1 >= maxLegs) continue;
          // Incoming trip and exact stop are part of the key because transfer rules depend on both.
          const key = tripKey(item.trip) + "/" + position.node;
          const label: Label = {
            journey,
            visited: resolveCall
              ? new Set(traversed)
              : new Set([...visited, place]),
          };
          const labels = next.get(key) ?? [];
          // Exact duplicates cost no extra search. Keep a small number of distinct histories for loop avoidance.
          const signature = (label.signature = [...label.visited]
            .sort()
            .join("|"));
          const duplicate = labels.findIndex(
            (other) => other.signature === signature,
          );
          if (duplicate >= 0) {
            if (compare(journey, labels[duplicate].journey) >= 0) continue;
            labels.splice(duplicate, 1);
          }
          labels.push(label);
          labels.sort((a, b) => compare(a.journey, b.journey));
          next.set(key, labels.slice(0, 3));
        }
      }

      if (round === 0) {
        for (const id of from) {
          const entries = departures.get(id) ?? [];
          for (
            let i = firstDeparture(entries, earliest);
            i < entries.length;
            i++
          ) {
            const item = entries[i];
            if (item.departure > (options.boardingEndEpoch ?? prepared.end))
              break;
            if (pastDeadline()) return;
            board(item, { journey: empty, visited: new Set() });
          }
        }
      } else {
        for (const prior of frontier) {
          if (pastDeadline()) return;
          const incoming = lastLeg(prior.journey);
          if (best && incoming.arrival > score(best)) continue;
          const stopId = incoming.alightNode;
          const endpoint = {
            stopId,
            routeId: incoming.route.id,
            tripId: incoming.trip.id,
          };
          for (const stop of transferDestinations(incoming, stopId)) {
            const entries = departures.get(stop);
            if (!entries) continue;
            const ready = incoming.arrival;
            const cutoff = Math.min(
              ready + maxTransferWaitSeconds,
              best ? score(best) : Math.min(prepared.end, ceiling),
            );
            for (
              let i = firstDeparture(entries, ready);
              i < entries.length && entries[i].departure <= cutoff;
              i++
            ) {
              if (pastDeadline()) return;
              const item = entries[i];
              if (
                (prepared.limits &&
                  item.index >=
                    (prepared.limits.get(item.trip)?.[round] ?? Infinity)) ||
                (allowedMode && item.trip.route.mode !== allowedMode) ||
                (finalLeg && !servesDestination.has(item.trip)) ||
                (lastUsefulAlight[maxLegs - round] &&
                  item.index >=
                    (lastUsefulAlight[maxLegs - round].get(item.trip) ?? -1))
              )
                continue;
              const change = transfers.match(endpoint, {
                stopId: stop,
                routeId: item.trip.route.id,
                tripId: item.trip.trip.id,
              });
              if (
                change &&
                (!options.requireWalkingTransfers || change.walk) &&
                item.departure >= ready + change.minimumSeconds
              )
                board(item, prior, change);
            }
          }
        }
      }
      frontier = [...next.values()].flat();
      if (!frontier.length) break;
    }
    return expired ? undefined : best;
  }
  const best = findBest(prepared.start);
  if (best && batch) {
    // Keep the first useful connection even when further alternatives are expensive.
    const deadline = performance.now() + 180;
    let previous = best;
    for (let i = 1; i < batch.limit && performance.now() < deadline; i++) {
      const later = findBest(previous.legs[0].departure + 1, deadline);
      if (!later) break;
      batch.alternatives.push(later);
      previous = later;
    }
  }
  return best;
}

export async function preparePassengerJourney(
  provider: PidPassengerProvider,
  query: PassengerQuery,
) {
  if (
    !validServiceDate(query.civilDate) ||
    !provider.coversServiceDate(query.civilDate)
  ) {
    throw new Error("PID passenger timetable does not cover this civil date");
  }
  const maximum = provider.getMaximumServiceSecond();
  const start = pragueInstant(query.civilDate, query.time, query.occurrence);
  if (
    serviceWindows(start, start, maximum).some(
      ({ serviceDate }) => !provider.coversServiceDate(serviceDate),
    )
  ) {
    throw new Error(
      "PID passenger timetable does not cover an overlapping service day",
    );
  }
  return preparePidProbe(
    provider,
    { ...query, modes: query.modes ?? query.legModes, maxTransfers: 0 },
    maximum,
  );
}

export function findPassengerJourney(
  provider: PidPassengerProvider,
  prepared: PassengerSearchTimetable,
  transfers: TransferIndex,
  query: PassengerQuery,
) {
  if (!provider.coversServiceDate(query.civilDate as ServiceDate)) {
    throw new Error("PID passenger timetable does not cover this civil date");
  }
  return searchPassengerTimetable(
    prepared,
    provider.getPassengerNormalization(),
    transfers,
    provider.resolveStop(query.from),
    provider.resolveStop(query.to),
    (id, date) => provider.isPassengerCallAvailable(id, date),
    query,
  );
}
