// Sonnenauf- und -untergang eines Tages in einer Zeitzone. Eigener Code nach dem Solar Calculator
// der NOAA (Global Monitoring Laboratory, https://gml.noaa.gov/grad/solcalc/), der auf Jean Meeus,
// „Astronomical Algorithms“, beruht. Genauigkeit etwa eine Minute zwischen ±72° Breite; Horizont
// mit Refraktion und Sonnenradius (90,833°).
import { dayOf, addDays } from "./time.js";

export interface SunTimes {
  /** Sonnenaufgang in ms */
  sunrise: number;
  /** Sonnenuntergang in ms */
  sunset: number;
}

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
/** Julianisches Datum von 1970-01-01 00:00 UTC */
const JD_UNIX = 2_440_587.5;
const ZENITH = 90.833;

/**
 * Sonnenauf- und -untergang am Tag `day` (`YYYY-MM-DD` in `timezone`) bei Breite `lat` und Länge
 * `lon` (Ost positiv). `null` bei Polartag oder Polarnacht.
 */
export function sunTimes(day: string, lat: number, lon: number, timezone: string): SunTimes | null {
  const sunrise = eventOnDay(day, lat, lon, timezone, true);
  const sunset = eventOnDay(day, lat, lon, timezone, false);
  return sunrise === null || sunset === null ? null : { sunrise, sunset };
}

/** Rechnet am UTC-Datum `day` und verschiebt um einen Tag, wenn die Ortszeit auf einen anderen Tag fällt */
function eventOnDay(
  day: string,
  lat: number,
  lon: number,
  timezone: string,
  rise: boolean,
): number | null {
  const first = eventUtc(day, lat, lon, rise);
  if (first === null) return null;
  const local = dayOf(first, timezone);
  if (local === day) return first;
  return eventUtc(addDays(day, local < day ? 1 : -1), lat, lon, rise);
}

/** Zeitpunkt in ms am UTC-Datum `day`, zweimal verfeinert */
function eventUtc(day: string, lat: number, lon: number, rise: boolean): number | null {
  const [year = 1970, month = 1, date = 1] = day.split("-").map(Number);
  const midnight = Date.UTC(year, month - 1, date);
  let minutes = 720 - 4 * lon;
  for (let pass = 0; pass < 2; pass++) {
    const next = minutesUtc(midnight / DAY_MS + JD_UNIX + minutes / 1440, lat, lon, rise);
    if (next === null) return null;
    minutes = next;
  }
  return midnight + Math.round(minutes * 60_000);
}

/** Minuten nach 00:00 UTC für das Ereignis nahe dem julianischen Datum `jd` */
function minutesUtc(jd: number, lat: number, lon: number, rise: boolean): number | null {
  const t = (jd - 2_451_545) / 36_525;
  const hourAngle = hourAngleDeg(lat, declinationDeg(t));
  if (hourAngle === null) return null;
  const delta = lon + (rise ? hourAngle : -hourAngle);
  return 720 - 4 * delta - equationOfTime(t);
}

/** Stundenwinkel des Horizonts in Grad, `null` wenn die Sonne nicht auf- oder untergeht */
function hourAngleDeg(lat: number, declination: number): number | null {
  const phi = lat * RAD;
  const delta = declination * RAD;
  const cosH =
    Math.cos(ZENITH * RAD) / (Math.cos(phi) * Math.cos(delta)) - Math.tan(phi) * Math.tan(delta);
  return cosH < -1 || cosH > 1 ? null : Math.acos(cosH) / RAD;
}

/** Mittlere Länge, mittlere Anomalie und Exzentrizität der Erdbahn für `t` (julianische Jahrhunderte) */
function orbit(t: number): { l0: number; m: number; e: number } {
  const l0 = (((280.46646 + t * (36_000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const m = 357.52911 + t * (35_999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  return { l0, m, e };
}

/** Schiefe der Ekliptik mit Nutationskorrektur in Grad */
function obliquity(t: number): number {
  const seconds = 21.448 - t * (46.815 + t * (0.00059 - t * 0.001813));
  const mean = 23 + (26 + seconds / 60) / 60;
  return mean + 0.00256 * Math.cos((125.04 - 1934.136 * t) * RAD);
}

/** Deklination der Sonne in Grad */
function declinationDeg(t: number): number {
  const { l0, m } = orbit(t);
  const mr = m * RAD;
  const center =
    Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mr) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mr) * 0.000289;
  const apparent = l0 + center - 0.00569 - 0.00478 * Math.sin((125.04 - 1934.136 * t) * RAD);
  return Math.asin(Math.sin(obliquity(t) * RAD) * Math.sin(apparent * RAD)) / RAD;
}

/** Zeitgleichung in Minuten */
function equationOfTime(t: number): number {
  const { l0, m, e } = orbit(t);
  const y = Math.tan((obliquity(t) * RAD) / 2) ** 2;
  const l = l0 * RAD;
  const mr = m * RAD;
  const value =
    y * Math.sin(2 * l) -
    2 * e * Math.sin(mr) +
    4 * e * y * Math.sin(mr) * Math.cos(2 * l) -
    0.5 * y * y * Math.sin(4 * l) -
    1.25 * e * e * Math.sin(2 * mr);
  return (4 * value) / RAD;
}
