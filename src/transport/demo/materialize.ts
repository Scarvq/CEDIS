import type {
  IsoWeekday,
  ServiceCalendar,
  ServiceDate,
  StopTime,
  Trip,
  TripId,
} from "../model";
import { demoProvenance, demoRoutes } from "./catalog";
import { demoOperatingWindow, demoTimetableProfiles } from "./timetables";

const timeZone = "Europe/Prague";
const dailyWeekdays = [1, 2, 3, 4, 5, 6, 7] as const;
const rollingRadiusDays = 366;
const firstSupportedDate = "0001-01-01";
const lastSupportedDate = "9999-12-31";
const pragueDateFormatter = new Intl.DateTimeFormat("en", {
  timeZone,
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

interface CalendarOptions {
  readonly startDate: string;
  readonly endDate: string;
  readonly weekdays?: readonly IsoWeekday[];
}

export interface DemoTimetableDay {
  readonly serviceDate: ServiceDate;
  readonly trips: readonly Trip[];
  readonly stopTimes: readonly StopTime[];
}

function utcMidnight(date: string): Date {
  return new Date(date + "T00:00:00.000Z");
}

function requireServiceDate(date: string): ServiceDate {
  const day = utcMidnight(date);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    date < firstSupportedDate ||
    !Number.isFinite(day.getTime()) ||
    day.toISOString().slice(0, 10) !== date
  ) {
    throw new RangeError(
      `Invalid service date "${date}". Expected a Gregorian date in YYYY-MM-DD format.`,
    );
  }
  return date as ServiceDate;
}

function calendarRange(start: string, end: string) {
  const startDate = requireServiceDate(start);
  const endDate = requireServiceDate(end);
  if (startDate > endDate) {
    throw new RangeError(
      "Calendar start date must be on or before its end date.",
    );
  }
  return { startDate, endDate };
}

function validateWeekdays(weekdays: readonly IsoWeekday[]) {
  if (
    weekdays.length === 0 ||
    new Set(weekdays).size !== weekdays.length ||
    weekdays.some((day) => !dailyWeekdays.includes(day))
  ) {
    throw new RangeError(
      "Calendar weekdays must be a nonempty set of ISO weekday numbers.",
    );
  }
}

export function createDemoCalendar({
  startDate: start,
  endDate: end,
  weekdays = dailyWeekdays,
}: CalendarOptions): ServiceCalendar {
  const range = calendarRange(start, end);
  validateWeekdays(weekdays);
  const serviceDays = [...weekdays].sort((a, b) => a - b);

  return {
    id: `calendar:cedis-demo:${range.startDate}:${range.endDate}:${serviceDays.join("")}`,
    ...range,
    timeZone,
    weekdays: serviceDays,
    provenance: demoProvenance,
  };
}

function currentPragueDate(): string {
  const parts = Object.fromEntries(
    pragueDateFormatter
      .formatToParts(new Date())
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
}

function shiftDate(date: ServiceDate, days: number): ServiceDate {
  const shifted = utcMidnight(date);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  if (shifted.getUTCFullYear() < 1) return firstSupportedDate;
  if (shifted.getUTCFullYear() > 9999) return lastSupportedDate;
  return requireServiceDate(shifted.toISOString().slice(0, 10));
}

export function createRollingDemoCalendar(
  referenceDate: string = currentPragueDate(),
): ServiceCalendar {
  const anchor = requireServiceDate(referenceDate);
  return {
    ...createDemoCalendar({
      startDate: shiftDate(anchor, -rollingRadiusDays),
      endDate: shiftDate(anchor, rollingRadiusDays),
    }),
    id: "calendar:cedis-demo:rolling",
  };
}

export function materializeDemoDay(
  date: string,
  calendar: ServiceCalendar = createRollingDemoCalendar(),
): DemoTimetableDay {
  const serviceDate = requireServiceDate(date);
  const { startDate, endDate } = calendarRange(
    calendar.startDate,
    calendar.endDate,
  );
  validateWeekdays(calendar.weekdays);
  if (serviceDate < startDate || serviceDate > endDate) {
    throw new RangeError(
      `Service date ${serviceDate} is outside the calendar range ${startDate}–${endDate}.`,
    );
  }

  const trips: Trip[] = [];
  const stopTimes: StopTime[] = [];
  const weekday = utcMidnight(serviceDate).getUTCDay() || 7;
  if (!calendar.weekdays.some((day) => day === weekday)) {
    return { serviceDate, trips, stopTimes };
  }

  for (const route of demoRoutes) {
    const timetable = demoTimetableProfiles[route.id];
    const lastSequence = route.stopIds.length - 1;
    const routeKey = route.id.slice("route:".length);
    if (timetable.intermediateOffsets.length !== lastSequence - 1) {
      throw new Error(`Timetable calls do not match route ${route.id}.`);
    }

    for (
      let departure = timetable.firstDeparture, slot = 0;
      departure + timetable.durationMinutes <= demoOperatingWindow.lastMinute;
      departure += timetable.headwayMinutes, slot += 1
    ) {
      const tripKey = `${routeKey}:${serviceDate}:${String(slot).padStart(2, "0")}`;
      const tripId: TripId = `trip:${tripKey}`;
      trips.push({
        id: tripId,
        routeId: route.id,
        calendarId: calendar.id,
        serviceDate,
        provenance: demoProvenance,
      });

      route.stopIds.forEach((stopId, sequence) => {
        const [arrivalOffset, departureOffset] =
          sequence === 0
            ? [null, 0]
            : sequence === lastSequence
              ? [timetable.durationMinutes, null]
              : timetable.intermediateOffsets[sequence - 1];

        stopTimes.push({
          id: `call:${tripKey}:${sequence}`,
          tripId,
          stopId,
          sequence,
          arrival: arrivalOffset === null ? null : departure + arrivalOffset,
          departure:
            departureOffset === null ? null : departure + departureOffset,
          provenance: demoProvenance,
        });
      });
    }
  }

  return { serviceDate, trips, stopTimes };
}
