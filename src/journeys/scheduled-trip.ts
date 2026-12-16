import { createHash } from "node:crypto";
import type { DisplayMapNetwork } from "../maps/contract";
import type { ServiceDate, StopId } from "../transport/model";
import type { PlannerMode, PlannerNetwork } from "./networks";
import { validServiceDate } from "./contract";

export interface BoardClock {
  date: ServiceDate;
  time: string;
}
export interface BoardContext extends BoardClock {
  network: PlannerNetwork;
  stop: string;
}
export interface DepartureRow {
  id: string;
  time: number;
  line: string;
  mode: PlannerMode;
  destination: string;
  platform?: string;
  requestStop?: boolean;
}

export interface ScheduledCall {
  name: string;
  arrival: number | null;
  departure: number | null;
  platform?: string;
  requestStop?: boolean;
  boardingOnly?: boolean;
  alightingOnly?: boolean;
  phoneBooking?: boolean;
}

export interface ScheduledTrip {
  line: string;
  mode: PlannerMode;
  regional?: boolean;
  destination: string;
  calls: ScheduledCall[];
  map?: { network: DisplayMapNetwork; stopIds: StopId[] };
}

export type TripResolver = (
  context: BoardContext,
  reference: string,
) => Promise<ScheduledTrip | undefined>;

// Timetable version and call sequence distinguish variants, repeated visits and re-used trip IDs.
export function departureReference(
  network: PlannerNetwork,
  version: string,
  tripId: string,
  serviceDate: string,
  sequence: number,
  stopId: string,
) {
  return createHash("sha256")
    .update(
      JSON.stringify([network, version, tripId, serviceDate, sequence, stopId]),
    )
    .digest("hex")
    .slice(0, 32);
}

export function boardClock(
  date?: string,
  time?: string,
): BoardClock | undefined {
  if (
    validServiceDate(date) &&
    typeof time === "string" &&
    /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)
  )
    return { date, time };
}

export function departureHref(context: BoardContext, trip?: string) {
  const search = new URLSearchParams({
    network: context.network,
    stop: context.stop,
    date: context.date,
    time: context.time,
  });
  if (trip) search.set("trip", trip);
  return (trip ? "/odjezdy/detail?" : "/odjezdy?") + search.toString();
}
