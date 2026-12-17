// Relative Zeit für Listen („vor 3 Stunden“, „gestern“) über Intl.RelativeTimeFormat
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["week", 7 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** Abstand von `then` zu `now` in der größten passenden Einheit, unter einer Minute „jetzt“ */
export function relativeTime(then: number, now: number, locale: string): string {
  const seconds = Math.round((then - now) / 1000);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const unit = UNITS.find(([, size]) => Math.abs(seconds) >= size);
  if (!unit) return format.format(0, "second");
  return format.format(Math.trunc(seconds / unit[1]), unit[0]);
}
