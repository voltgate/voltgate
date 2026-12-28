// Tage und Uhrzeiten in einer IANA-Zeitzone (Intl), inklusive Sommer- und Winterzeit. Öffentlich über
// `@voltgate/sdk/worker` (Strategien) und `@voltgate/sdk/view` (Views, Zeitzone aus `ctx.timezone()`),
// im Core über `@voltgate/sdk/internal`.
const formatters = new Map<string, Intl.DateTimeFormat>();

interface Parts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function formatter(timezone: string): Intl.DateTimeFormat {
  let format = formatters.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hourCycle: "h23",
      ...{ year: "numeric", month: "2-digit", day: "2-digit" },
      ...{ hour: "2-digit", minute: "2-digit", second: "2-digit" },
    });
    formatters.set(timezone, format);
  }
  return format;
}

function partsOf(ts: number, timezone: string): Parts {
  const values: Record<string, number> = {};
  for (const part of formatter(timezone).formatToParts(new Date(ts))) {
    if (part.type !== "literal") values[part.type] = Number(part.value);
  }
  const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = values;
  return { year, month, day, hour, minute, second };
}

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

/** Zeitzone des Systems */
export function systemTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function isValidTimezone(timezone: string): boolean {
  try {
    formatter(timezone);
    return true;
  } catch {
    // RangeError: unbekannte Zeitzone, das ist hier die erwartete Antwort
    return false;
  }
}

/** Tag `YYYY-MM-DD` des Zeitpunkts in der Zeitzone */
export function dayOf(ts: number, timezone: string): string {
  const p = partsOf(ts, timezone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** Stunde `HH` des Zeitpunkts in der Zeitzone */
export function hourOf(ts: number, timezone: string): string {
  return pad(partsOf(ts, timezone).hour);
}

/** `YYYY-MM-DD HH:MM:SS` in der Zeitzone (CSV) */
export function localDateTime(ts: number, timezone: string): string {
  const p = partsOf(ts, timezone);
  return `${dayOf(ts, timezone)} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** Abstand der Ortszeit zu UTC in ms zum Zeitpunkt `ts` */
function offsetMs(ts: number, timezone: string): number {
  const p = partsOf(ts, timezone);
  const local = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return local - Math.floor(ts / 1000) * 1000;
}

/** Beginn des Tages (00:00 Ortszeit) in ms */
export function startOfDay(day: string, timezone: string): number {
  return atLocalTime(day, 0, timezone);
}

/**
 * Zeitpunkt der Ortszeit `minutes` (seit 00:00) am Tag `day` in ms. Fällt die Uhrzeit in die
 * Lücke der Umstellung auf Sommerzeit, gilt die Zeit danach (02:30 → 03:30).
 */
export function atLocalTime(day: string, minutes: number, timezone: string): number {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  const guess = Date.UTC(year, month - 1, date) + minutes * 60_000;
  const first = guess - offsetMs(guess, timezone);
  const second = guess - offsetMs(first, timezone);
  // Verschiedene Abstände zu UTC: Die Uhrzeit liegt in der Lücke, die spätere Näherung ist danach
  const gap = offsetMs(first, timezone) !== offsetMs(second, timezone);
  return gap ? Math.max(first, second) : second;
}

/** Minuten seit 00:00 aus `HH:MM`, sonst `null` */
export function parseTimeOfDay(text: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** `HH:MM` des Zeitpunkts in der Zeitzone */
export function timeOfDay(ts: number, timezone: string): string {
  const p = partsOf(ts, timezone);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** Tag `n` Tage nach `day` (Kalender, ohne Zeitzone) */
export function addDays(day: string, n: number): string {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, date + n)).toISOString().slice(0, 10);
}

/** Ende des Tages von `ts` (Beginn des Folgetags) in ms */
export function endOfDay(ts: number, timezone: string): number {
  return startOfDay(addDays(dayOf(ts, timezone), 1), timezone);
}

/** Wochentag 0 = Montag … 6 = Sonntag */
export function weekday(day: string): number {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return (new Date(Date.UTC(year, month - 1, date)).getUTCDay() + 6) % 7;
}
