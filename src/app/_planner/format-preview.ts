import { locale, messages } from "../../i18n";

const timeZone = "Europe/Prague";
const numberFormat = new Intl.NumberFormat(locale);
const plural = new Intl.PluralRules(locale);
const shortDate = new Intl.DateTimeFormat(locale, {
  timeZone,
  weekday: "short",
  day: "numeric",
  month: "numeric",
});
const fullDate = new Intl.DateTimeFormat(locale, {
  timeZone,
  weekday: "long",
  day: "numeric",
  month: "numeric",
  year: "numeric",
});
const durationFormat = new Intl.DurationFormat(locale, { style: "short" });
const price = new Intl.NumberFormat(locale, {
  style: "currency",
  currency: "CZK",
  maximumFractionDigits: 0,
});

export function formatPreviewDate(value: Date, long = false): string {
  const date = (long ? fullDate : shortDate).format(value);
  return date.charAt(0).toLocaleUpperCase(locale) + date.slice(1);
}

export function formatDuration(start: Date, end: Date): string {
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  return durationFormat.format({
    hours: Math.floor(minutes / 60),
    minutes: minutes % 60,
  });
}

export function formatPrice(value: number): string {
  return messages.showcase.priceFrom.replace("{price}", price.format(value));
}

export function formatDistance(value: number): string {
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "kilometer",
  }).format(value);
}

export function formatTransfers(count: number): string {
  if (count === 0) return messages.showcase.direct;
  const form = plural.select(count);
  return messages.showcase.transferCount[
    form === "one" || form === "few" ? form : "other"
  ].replace("{count}", numberFormat.format(count));
}
