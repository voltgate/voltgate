// Texte des Popups „Verhalten im Modus Smart“ (`outlook-dialog.ts`, Kopf in `outlook-head.ts`): Hinweis bei
// Handschaltung bzw. festem Modus, Einschaltschwelle, Erlaubnis, Zeile je Strategie
// und der Link zur Geräteseite; für die Zeitleisten Klasse je Slot, Achse, Name für Screenreader und
// „Nächster Lauf“. Rein, ohne DOM.
import type {
  AssetOutlook,
  ConsumerStatus,
  OutlookSlot,
  OutlookStrategy,
  OutlookThreshold,
} from "@voltgate/sdk/schema";
import { dayOf, timeOfDay } from "@voltgate/sdk/view";
import { powerText } from "./format.js";
import { IDLE_POWER } from "./kpis.js";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Sprache und Zeitzone für Uhrzeiten und Leistungen */
export interface TextEnv {
  t: Translate;
  locale: string;
  timezone: string;
}

const NS = "view-overview.outlook";

/**
 * Darunter lernt die Regelung keine Leistung [W]: gleicher Wert wie `LEARN_MIN_POWER` im Core
 * (geprüft in `scripts/test/learn-min-power.test.mjs`)
 */
export const LEARN_MIN_POWER = 10;

/** Linktext unten: Admin „Einstellungen ändern“, sonst „Zum Gerät“ */
export function linkKey(admin: boolean): string {
  return `${NS}.link.${admin ? "settings" : "device"}`;
}

/** Hinweis mit Schloss ohne Erlaubnis bzw. ohne Schaltfunktion; `null` mit Erlaubnis */
export function switchingText(
  outlook: Pick<AssetOutlook, "switching">,
  admin: boolean,
  t: Translate,
): { heading: string; text: string } | null {
  if (outlook.switching === "allowed") return null;
  if (outlook.switching === "unsupported") return { heading: t(`${NS}.unsupported`), text: "" };
  const text = t(`${NS}.${admin ? "notAllowedAdmin" : "notAllowedUser"}`);
  return { heading: t(`${NS}.notAllowed`), text };
}

/**
 * Handschaltung: „An (Handschaltung) · zurück zu Smart um 00:00“ bzw. ohne Ende; Modus An bzw. Aus:
 * „Gerade fest An. Im Modus Smart gilt:“; sonst `null`
 */
export function modeHint(outlook: AssetOutlook, env: TextEnv): string | null {
  const { manual, mode } = outlook;
  const { t } = env;
  if (manual) {
    const state = t(`${NS}.state.${manual.mode}`);
    if (manual.until === null) return t(`${NS}.manualKeep`, { state });
    const time = timeOfDay(manual.until, env.timezone);
    return t(`${NS}.manualUntil`, { state, mode: t(`core.control.mode.${mode}`), time });
  }
  if (mode === "on" || mode === "off")
    return t(`${NS}.fixed`, { mode: t(`core.control.mode.${mode}`) });
  return null;
}

/** Live-Zustand des Verbrauchers und Recht des Betrachters für den Hinweis ohne bekannte Leistung */
export interface ThresholdViewer {
  consumer: Pick<ConsumerStatus, "on" | "power" | "quality"> | undefined;
  admin: boolean;
}

/** Läuft, braucht aber zu wenig, als dass die Regelung die Leistung lernt (ohne Verbrauch: offen) */
function isTooLowToLearn({ consumer }: ThresholdViewer): boolean {
  if (consumer?.on !== true || consumer.quality !== "good" || consumer.power === null) return false;
  return consumer.power >= IDLE_POWER && consumer.power < LEARN_MIN_POWER;
}

/** Ohne bekannte Leistung: Hinweis aufs Lernen bzw. auf die Nennleistung, die nur ein Admin einträgt */
function unknownPowerText(viewer: ThresholdViewer, env: Omit<TextEnv, "timezone">): string {
  if (!isTooLowToLearn(viewer)) return env.t(`${NS}.threshold.unknown`);
  const min = powerText(LEARN_MIN_POWER, env.locale);
  return env.t(`${NS}.threshold.${viewer.admin ? "tooLowAdmin" : "tooLowUser"}`, { min });
}

/**
 * „Schaltet ein ab 1,2 kW Überschuss (Nennleistung 1,5 kW × Sonnenanteil 80 %)“, je nach Herkunft
 * des Bedarfs; ohne bekannte Leistung der Hinweis aus `unknownPowerText`
 */
export function thresholdText(
  threshold: OutlookThreshold,
  viewer: ThresholdViewer,
  env: Omit<TextEnv, "timezone">,
): string {
  const { watts, need, sunShare, basis } = threshold;
  if (watts === null || need === null || basis === null) return unknownPowerText(viewer, env);
  return env.t(`${NS}.threshold.${basis}`, {
    watts: powerText(watts, env.locale),
    need: powerText(need, env.locale),
    share: sunShare,
  });
}

/**
 * Zeile unter dem Namen einer Strategie: Hinweis der Strategie, „Ausblick gerade nicht verfügbar“
 * oder ohne geplante Zeiten „Kein Zeitplan“; `null`, wenn nur die Zeitleiste steht
 */
export function strategyLine(strategy: OutlookStrategy, t: Translate): string | null {
  if (strategy.state === "failed") return t(`${NS}.unavailable`);
  if (strategy.note) return t(strategy.note.key, strategy.note.params);
  return strategy.slots.length === 0 ? t(`${NS}.noSchedule`) : null;
}

/** Klasse eines Balkens der Zeitleiste: Art der Vorgabe, beim Speicher der Modus */
export function slotClass(slot: Pick<OutlookSlot, "kind" | "value">): string {
  if (slot.kind !== "battery-mode") return slot.kind;
  return typeof slot.value === "string" ? slot.value : "normal";
}

const SIX_HOURS = 6 * 3_600_000;

/** Drei Marken der Achse im Abstand von 6 h, je auf die volle Stunde der Anlage abgerundet */
export function axisMarks(
  from: number,
  to: number,
  timezone: string,
): { ts: number; label: string }[] {
  const marks = [1, 2, 3].map((step) => fullHour(from + step * SIX_HOURS, timezone));
  return marks
    .filter((ts) => ts > from && ts < to)
    .map((ts) => ({ ts, label: timeOfDay(ts, timezone) }));
}

/** Volle Stunde in der Zeitzone (auch bei Zonen mit halben Stunden Versatz) */
export function fullHour(ts: number, timezone: string): number {
  const minutes = Number(timeOfDay(ts, timezone).slice(3, 5));
  return ts - (ts % 60_000) - minutes * 60_000;
}

/** Slots, die „Nächster Lauf“ bzw. „Nächstes Netzladen“ zählen: an, Mindestleistung, Netzladen */
function isRun(slot: OutlookSlot): boolean {
  return slot.kind === "force-on" || slot.kind === "min-power" || slotClass(slot) === "charge";
}

/** Frühester Slot, der jetzt läuft oder noch beginnt, mit dem Namen seiner Strategie */
export function nextRun(
  strategies: readonly OutlookStrategy[],
  now: number,
): { slot: OutlookSlot; name: string } | null {
  let next: { slot: OutlookSlot; name: string } | null = null;
  for (const strategy of strategies) {
    const slot = strategy.slots.find((each) => isRun(each) && each.end > now);
    if (slot && (!next || slot.start < next.slot.start)) next = { slot, name: strategy.name };
  }
  return next;
}

/**
 * „Nächster Lauf: heute 23:15 · Strompreis“, beim Speicher „Nächstes Netzladen: morgen 02:00 · …“;
 * läuft der Slot schon, „Läuft gerade · …“ bzw. „Lädt gerade aus dem Netz · …“
 */
export function nextRunText(
  run: { slot: OutlookSlot; name: string },
  now: number,
  env: Omit<TextEnv, "locale">,
): string {
  const { t, timezone } = env;
  const kind = slotClass(run.slot) === "charge" ? "charge" : "run";
  const strategy = t(run.name);
  if (run.slot.start <= now) return t(`${NS}.next.${kind}Now`, { strategy });
  const today = dayOf(run.slot.start, timezone) === dayOf(now, timezone);
  const day = t(`${NS}.${today ? "today" : "tomorrow"}`);
  const time = timeOfDay(run.slot.start, timezone);
  return t(`${NS}.next.${kind}`, { day, time, strategy });
}

/** Zugänglicher Name der Zeitleiste: „Strompreis: an 23:15–00:00, Mindestleistung 02:00–03:00“ */
export function timelineLabel(strategy: OutlookStrategy, env: Omit<TextEnv, "locale">): string {
  const { t, timezone } = env;
  const parts = strategy.slots.map((slot) => {
    const span = `${timeOfDay(slot.start, timezone)}–${timeOfDay(slot.end, timezone)}`;
    return `${t(`${NS}.kind.${slotClass(slot)}`)} ${span}`;
  });
  return `${t(strategy.name)}: ${parts.join(", ")}`;
}
