import type { StopId } from "../../transport/model";
import type {
  NetworkMode,
  NetworkRoute,
  NetworkStopTime,
  NetworkTrip,
  StopGroupId,
} from "../../transport/network";
import { resolvePassengerStops, type PidNormalization } from "./normalize.ts";
import type { PidPassengerProvider } from "./PidPassengerProvider.ts";
import { pragueInstant, serviceWindows } from "./service-time.ts";
import type { ScheduledTransfer, TransferIndex } from "./transfers.ts";

type Trip = NetworkTrip & { readonly stopTimes: readonly NetworkStopTime[] };

export interface ScheduledTrip {
  readonly trip: Trip;
  readonly route: NetworkRoute;
  readonly anchor: number;
}

export interface PidProbeQuery {
  readonly from: StopGroupId | StopId;
  readonly to: StopGroupId | StopId;
  readonly civilDate: string;
  readonly time: string;
  readonly occurrence?: "earlier" | "later";
  readonly horizonMinutes: number;
  readonly modes?: readonly NetworkMode[];
  readonly busService?: "city" | "regional";
  readonly maxTransfers: 0 | 1;
  readonly requireTransfer?: boolean;
  readonly requireModeChange?: boolean;
}

export interface RoutingLeg extends ScheduledTrip {
  readonly board: number;
  readonly alight: number;
  readonly departure: number;
  readonly arrival: number;
}

export interface PidProbeJourney {
  readonly legs: readonly RoutingLeg[];
  readonly transfer?: ScheduledTransfer;
}

export async function preparePidProbe(
  provider: PidPassengerProvider,
  query: PidProbeQuery,
  latestServiceSecond: number,
) {
  if (
    !Number.isInteger(query.horizonMinutes) ||
    query.horizonMinutes < 1 ||
    query.horizonMinutes > 240
  ) {
    throw new Error(
      "A PID readiness probe needs a time window of 1–240 minutes",
    );
  }
  const start = pragueInstant(query.civilDate, query.time, query.occurrence);
  const end = start + query.horizonMinutes * 60;
  const windows = serviceWindows(start, end, latestServiceSecond);
  const routes = new Map(
    (await provider.getRoutes()).map((route) => [route.id, route]),
  );
  const timetable: ScheduledTrip[] = [];
  for (const window of windows) {
    const trips = await provider.getTripsInServiceWindow(
      window.serviceDate,
      window.start,
      window.end,
      query.modes,
    );
    for (const trip of trips) {
      const route = routes.get(trip.routeId);
      if (
        route &&
        (!query.busService || route.busService === query.busService)
      ) {
        timetable.push({ trip, route, anchor: window.anchor });
      }
    }
  }
  return { start, end, windows, timetable };
}

export function searchPidProbe(
  prepared: { start: number; end: number; timetable: readonly ScheduledTrip[] },
  from: ReadonlySet<StopId>,
  to: ReadonlySet<StopId>,
  passengerStops: ReadonlySet<StopId>,
  transfers: TransferIndex,
  options: Pick<
    PidProbeQuery,
    "maxTransfers" | "requireTransfer" | "requireModeChange"
  >,
): PidProbeJourney | undefined {
  const { start, end, timetable } = prepared;
  const continuations = new Map<StopId, RoutingLeg[]>();
  let best: PidProbeJourney | undefined;

  function consider(
    first: RoutingLeg,
    continuation?: RoutingLeg,
    transfer?: ScheduledTransfer,
  ) {
    const arrival = continuation?.arrival ?? first.arrival;
    const transfers = continuation ? 1 : 0;
    const bestArrival = best?.legs.at(-1)?.arrival ?? Infinity;
    if (
      arrival < bestArrival ||
      (arrival === bestArrival &&
        (transfers + 1 < best!.legs.length ||
          (transfers + 1 === best!.legs.length &&
            first.departure < best!.legs[0].departure)))
    ) {
      best = { legs: continuation ? [first, continuation] : [first], transfer };
    }
  }

  function canBoard(call: NetworkStopTime) {
    return (
      passengerStops.has(call.stopId) &&
      call.pickup === "regular" &&
      call.departureSeconds !== null
    );
  }

  function canAlight(call: NetworkStopTime) {
    return (
      passengerStops.has(call.stopId) &&
      call.dropOff === "regular" &&
      call.arrivalSeconds !== null
    );
  }

  if (options.maxTransfers) {
    for (const scheduled of timetable) {
      const { trip, anchor } = scheduled;
      let destination: number | undefined;
      let arrival: number | undefined;
      for (let board = trip.stopTimes.length - 1; board >= 0; board--) {
        const call = trip.stopTimes[board];
        if (
          destination !== undefined &&
          arrival !== undefined &&
          canBoard(call)
        ) {
          const departure = anchor + call.departureSeconds!;
          if (departure >= start && departure <= arrival) {
            const leg = {
              ...scheduled,
              board,
              alight: destination,
              departure,
              arrival,
            };
            const list = continuations.get(call.stopId) ?? [];
            list.push(leg);
            continuations.set(call.stopId, list);
          }
        }
        if (to.has(call.stopId) && canAlight(call)) {
          const time = anchor + call.arrivalSeconds!;
          if (time <= end) {
            destination = board;
            arrival = time;
          }
        }
      }
    }
    for (const legs of continuations.values())
      legs.sort((a, b) => a.departure - b.departure);
  }

  for (const scheduled of timetable) {
    const { trip, anchor } = scheduled;
    let board: number | undefined;
    let departure = 0;
    for (const [alight, call] of trip.stopTimes.entries()) {
      if (board !== undefined && canAlight(call)) {
        const arrival = anchor + call.arrivalSeconds!;
        if (arrival > end || arrival > (best?.legs.at(-1)?.arrival ?? Infinity))
          break;
        if (arrival >= departure) {
          const leg = { ...scheduled, board, alight, departure, arrival };
          if (
            to.has(call.stopId) &&
            !options.requireTransfer &&
            !options.requireModeChange
          )
            consider(leg);
          if (options.maxTransfers) {
            const fromEndpoint = {
              stopId: call.stopId,
              routeId: trip.routeId,
              tripId: trip.id,
            };
            for (const stopId of transfers.destinations(fromEndpoint)) {
              for (const next of continuations.get(stopId) ?? []) {
                if (
                  next.departure < arrival ||
                  next.arrival > (best?.legs.at(-1)?.arrival ?? Infinity) ||
                  (next.trip.id === trip.id &&
                    next.trip.serviceDate === trip.serviceDate) ||
                  (options.requireModeChange &&
                    next.route.mode === scheduled.route.mode)
                )
                  continue;
                const change = transfers.match(fromEndpoint, {
                  stopId,
                  routeId: next.trip.routeId,
                  tripId: next.trip.id,
                });
                if (change && next.departure >= arrival + change.minimumSeconds)
                  consider(leg, next, change);
              }
            }
          }
        }
      }

      if (board === undefined && from.has(call.stopId) && canBoard(call)) {
        const time = anchor + call.departureSeconds!;
        if (time >= start && time <= end) {
          board = alight;
          departure = time;
        }
      }
    }
  }
  return best;
}

export function routePidProbe(
  prepared: Awaited<ReturnType<typeof preparePidProbe>>,
  network: PidNormalization,
  transfers: TransferIndex,
  query: PidProbeQuery,
) {
  const from = new Set(resolvePassengerStops(network, query.from));
  const to = new Set(resolvePassengerStops(network, query.to));
  if (!from.size || !to.size || query.from === query.to) return;
  const passenger = new Set([...network.byPlace.values()].flat());
  return searchPidProbe(prepared, from, to, passenger, transfers, query);
}
