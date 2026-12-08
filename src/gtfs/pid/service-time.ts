import type { ServiceDate } from "../../transport/model";
import { validServiceDate } from "../schema.ts";

const zone = "Europe/Prague";
const secondsPerDay = 86_400;
const formatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: zone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function pragueCivilTime(epochSecond: number) {
  const local = formatter
    .format(new Date(epochSecond * 1000))
    .replace(" ", "T");
  return { date: local.slice(0, 10) as ServiceDate, time: local.slice(11) };
}

export function pragueInstant(
  date: string,
  time: string,
  occurrence: "earlier" | "later" = "earlier",
) {
  if (
    !validServiceDate(date) ||
    !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)
  ) {
    throw new Error("Expected a valid Prague civil date and time");
  }
  const clock = time.length === 5 ? time + ":00" : time;
  const utc = Date.parse(date + "T" + clock + "Z") / 1000;
  // Sample both sides of any offset change. Accept only the instants that round-trip.
  const possible = new Set<number>();
  for (const sample of [utc - secondsPerDay, utc, utc + secondsPerDay]) {
    const local = pragueCivilTime(sample);
    const offset =
      Date.parse(local.date + "T" + local.time + "Z") / 1000 - sample;
    const instant = utc - offset;
    const roundTrip = pragueCivilTime(instant);
    if (roundTrip.date === date && roundTrip.time === clock)
      possible.add(instant);
  }
  const matches = [...possible].sort((a, b) => a - b);
  const instant = occurrence === "later" ? matches.at(-1) : matches[0];
  if (instant === undefined)
    throw new Error("This time is skipped by the Prague DST change");
  return instant;
}

export function gtfsServiceStart(serviceDate: string) {
  // GTFS measures service time from local noon minus 12 elapsed hours.
  return pragueInstant(serviceDate, "12:00") - 43_200;
}

export interface ServiceWindow {
  readonly serviceDate: ServiceDate;
  readonly anchor: number;
  readonly start: number;
  readonly end: number;
}

export function serviceWindows(
  start: number,
  end: number,
  latestServiceSecond: number,
): ServiceWindow[] {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end < start ||
    !Number.isSafeInteger(latestServiceSecond) ||
    latestServiceSecond < 0
  ) {
    throw new Error("Invalid query or timetable time window");
  }
  const first =
    Date.parse(pragueCivilTime(start).date + "T00:00:00Z") / 1000 -
    (Math.floor(latestServiceSecond / secondsPerDay) + 1) * secondsPerDay;
  const last =
    Date.parse(pragueCivilTime(end).date + "T00:00:00Z") / 1000 + secondsPerDay;
  const windows: ServiceWindow[] = [];
  for (let day = first; day <= last; day += secondsPerDay) {
    const serviceDate = new Date(day * 1000)
      .toISOString()
      .slice(0, 10) as ServiceDate;
    const anchor = gtfsServiceStart(serviceDate);
    const low = Math.max(0, start - anchor);
    const high = Math.min(latestServiceSecond, end - anchor);
    if (low <= high)
      windows.push({ serviceDate, anchor, start: low, end: high });
  }
  return windows;
}
