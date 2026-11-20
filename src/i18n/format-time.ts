import { locale } from "./index";

const localTime = new Intl.DateTimeFormat(locale, {
  timeZone: "Europe/Prague",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatLocalTime(instant: Date): string {
  return localTime.format(instant);
}
