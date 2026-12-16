import { locale } from "../i18n";

const pragueClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Prague",
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const serviceDateFormatter = new Intl.DateTimeFormat(locale, {
  dateStyle: "long",
  timeZone: "UTC",
});

export function pragueDeparture(now: Date, offsetMinutes = 0) {
  const instant = new Date(now.getTime() + offsetMinutes * 60_000);
  const parts = Object.fromEntries(
    pragueClock.formatToParts(instant).map(({ type, value }) => [type, value]),
  );
  return {
    date: parts.year + "-" + parts.month + "-" + parts.day,
    time: parts.hour + ":" + parts.minute,
  };
}

export function parseDepartureTime(value: string): number {
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value)) return NaN;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function formatServiceMinute(minutes: number) {
  return (
    String(Math.floor(minutes / 60)).padStart(2, "0") +
    ":" +
    String(minutes % 60).padStart(2, "0")
  );
}

export function formatJourneyMinute(minutes: number) {
  const day = Math.floor(minutes / 1440);
  return (
    formatServiceMinute(minutes % 1440) + (day > 0 ? " (+" + day + ")" : "")
  );
}

export function formatServiceDate(date: string) {
  return serviceDateFormatter.format(new Date(date + "T00:00:00Z"));
}
