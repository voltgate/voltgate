// Inhalt des Popups für einen Speicher (rein, ohne DOM): welche Strategie die Kurve liefert, die
// Überschrift und die vier Werte. In der Überschrift geht vor, was die Regelung gerade tut: eine
// Pause, dann ein Modus, der vom Plan abweicht; danach sagt sie, was der Plan als Nächstes vorhat.
// Dazu Hinweise, wann die Kurve nicht alles zeigt, und der Satz ohne Kurve.
import type {
  AssetOutlook,
  BatteryMode,
  OutlookSlot,
  OutlookStorage,
  OutlookStrategy,
  Reason,
} from "@voltgate/sdk/schema";
import { addDays, dayOf, slotAt, timeOfDay } from "@voltgate/sdk/view";
import { energyText, percentText } from "./format.js";
import {
  nextRun,
  nextRunText,
  slotClass,
  strategyLine,
  type TextEnv,
  type Translate,
} from "./outlook-model.js";

const NS = "view-overview.outlook.storage";

/** Bis so viele Prozentpunkte über der Reserve gilt sie als erreicht */
const RESERVE_MARGIN = 1;

/** Strategie, deren Plan die Kurve zeigt */
export interface StoragePlan {
  strategy: OutlookStrategy;
  storage: OutlookStorage;
}

/** Erste Strategie mit geplantem Ladestand, sonst `null` */
export function planOf(outlook: Pick<AssetOutlook, "strategies">): StoragePlan | null {
  for (const strategy of outlook.strategies) {
    if (strategy.storage) return { strategy, storage: strategy.storage };
  }
  return null;
}

/** Strategie ohne Kurve, die vor der gezeigten geht und Netzladen plant, sonst `null` */
export function precedingCharge(outlook: Pick<AssetOutlook, "strategies">): OutlookStrategy | null {
  const shown = outlook.strategies.findIndex((strategy) => strategy.storage);
  const before = outlook.strategies.slice(0, Math.max(shown, 0));
  return before.find((strategy) => slotsOf(strategy, "charge").length > 0) ?? null;
}

/** Kleinere Abstände zum Ende der 24 h entstehen durch den Cache des Core und zählen nicht */
const END_MARGIN = 15 * 60_000;

/** Ende des Plans, wenn er vor den 24 h endet, sonst `null` */
export function earlyEnd(
  { storage }: StoragePlan,
  { to }: Pick<AssetOutlook, "to">,
): number | null {
  const end = storage.soc.at(-1)?.ts ?? to;
  return end <= to - END_MARGIN ? end : null;
}

/** Modus, den die Strategie zum Zeitpunkt `ts` vorsieht; ohne Slot `normal` */
export function plannedMode(strategy: OutlookStrategy | undefined, ts: number): BatteryMode {
  const slot = slotAt(modeSlots(strategy), ts);
  const mode = slot && slotClass(slot);
  return mode === "charge" || mode === "hold" ? mode : "normal";
}

/** Lädt der gezeigte Plan gerade aus dem Netz? */
export function isPlanCharging(outlook: AssetOutlook): boolean {
  return plannedMode(planOf(outlook)?.strategy, outlook.from) === "charge";
}

const modeSlots = (strategy: OutlookStrategy | undefined): OutlookSlot[] =>
  strategy?.slots.filter((slot) => slot.kind === "battery-mode") ?? [];

/** Slots des Plans mit diesem Modus */
export function slotsOf(strategy: OutlookStrategy, mode: BatteryMode): OutlookSlot[] {
  return modeSlots(strategy).filter((slot) => slot.value === mode);
}

/** Ende des letzten Netzladens in den 24 h, sonst `null` */
export function chargeEnd(strategy: OutlookStrategy): number | null {
  return slotsOf(strategy, "charge").at(-1)?.end ?? null;
}

/** Ladestand der Kurve zu einem Zeitpunkt, zwischen den Punkten linear; außerhalb der Rand */
export function socAt({ soc }: Pick<OutlookStorage, "soc">, ts: number): number {
  const next = soc.findIndex((point) => point.ts >= ts);
  if (next === -1) return soc.at(-1)?.value ?? 0;
  const [before, after] = [soc[next - 1], soc[next]];
  if (!before || after.ts === ts) return after.value;
  const share = (ts - before.ts) / (after.ts - before.ts);
  return before.value + share * (after.value - before.value);
}

/** Zeitpunkt, zu dem der Plan die Reserve erreicht, sonst `null` */
export function reserveAt({ soc, reserveSoc }: OutlookStorage, until = Infinity): number | null {
  const low = (value: number) => value <= reserveSoc + RESERVE_MARGIN;
  return soc.find((point) => point.ts <= until && low(point.value))?.ts ?? null;
}

/** Ladestand nach dem letzten Netzladen; ohne Angabe der Strategie aus der Kurve */
function targetOf({ strategy, storage }: StoragePlan): number {
  return storage.targetSoc ?? socAt(storage, chargeEnd(strategy) ?? Infinity);
}

/** Ladestand ganzzahlig: „43 %“ */
export const socText = (value: number, locale: string) => percentText(Math.round(value), locale);

const reasonText = (reason: Reason, t: Translate) => t(reason.key, reason.params);

/** Überschrift: was die Batterie gerade tut bzw. als Nächstes vorhat; die erste passende Regel gilt */
export function headlineOf(outlook: AssetOutlook, pause: Reason | null, env: TextEnv): string {
  if (pause) return reasonText(pause, env.t);
  const mode = outlook.battery?.mode ?? "normal";
  if (outlook.strategies.length === 0 && mode === "normal") return env.t(`${NS}.headline.self`);
  const plan = planOf(outlook);
  const source = plan?.strategy ?? outlook.strategies.find((each) => each.slots.length > 0);
  const planned = plannedMode(source, outlook.from);
  const { battery } = outlook;
  if (battery && battery.mode !== planned) return reasonText(battery.reason, env.t);
  if (planned !== "normal") return currentText(planned, outlook, env);
  return (plan && upcomingText(plan, outlook, env)) ?? fallbackText(outlook, plan, env);
}

/** Der Plan lädt bzw. hält jetzt; ohne Entscheidung der Regelung nie als Tatsache */
function currentText(mode: BatteryMode, outlook: AssetOutlook, env: TextEnv): string {
  const { t, locale, timezone } = env;
  if (!outlook.battery) return t(`${NS}.headline.waiting`);
  if (mode === "hold") return t(`${NS}.headline.holding`);
  const plan = planOf(outlook);
  const end = plan && chargeEnd(plan.strategy);
  if (!plan || end === null) return fallbackText(outlook, plan, env);
  const params = { time: timeOfDay(end, timezone), soc: socText(targetOf(plan), locale) };
  return t(`${NS}.headline.charging`, params);
}

/** Nächstes Netzladen bzw. Halten in den 24 h, sonst das Netzladen danach; `null` ohne beides */
function upcomingText(plan: StoragePlan, outlook: AssetOutlook, env: TextEnv): string | null {
  const { t, locale, timezone } = env;
  const { strategy, storage } = plan;
  const planned = modeSlots(strategy).filter((slot) => slotClass(slot) !== "normal");
  const next = planned.find((slot) => slot.start > outlook.from);
  if (!next) return laterText(storage, outlook.from, env);
  const time = timeOfDay(next.start, timezone);
  if (slotClass(next) === "hold") return t(`${NS}.headline.holdFrom`, { time });
  const key = reserveAt(storage, next.start) === null ? "supplyThenCharge" : "chargeFrom";
  return t(`${NS}.headline.${key}`, { time, soc: socText(targetOf(plan), locale) });
}

/** „…, Netzladen erst ab morgen 22:00“ */
function laterText(storage: OutlookStorage, now: number, env: TextEnv): string | null {
  const at = storage.nextChargeAt;
  if (at === null || at <= now) return null;
  const key = reserveAt(storage) === null ? "supplyChargeLater" : "chargeLater";
  const params = { day: dayWord(at, now, env), time: timeOfDay(at, env.timezone) };
  return env.t(`${NS}.headline.${key}`, params);
}

/** „heute“, „morgen“ bzw. „übermorgen“ in der Zeitzone der Anlage */
function dayWord(ts: number, now: number, { t, timezone }: TextEnv): string {
  const [day, today] = [dayOf(ts, timezone), dayOf(now, timezone)];
  if (day === today) return t("view-overview.outlook.today");
  const tomorrow = day === addDays(today, 1);
  return t(`view-overview.outlook.${tomorrow ? "tomorrow" : "dayAfterTomorrow"}`);
}

/** Netzladen einer Strategie ohne Kurve, sonst die Kurzinfo der gezeigten bzw. ersten Strategie */
function fallbackText(outlook: AssetOutlook, plan: StoragePlan | null, env: TextEnv): string {
  const run = plan ? null : nextRun(outlook.strategies, outlook.from);
  if (run) return nextRunText(run, outlook.from, env);
  const strategy = plan?.strategy ?? outlook.strategies[0];
  return (strategy && strategyLine(strategy, env.t)) ?? env.t("view-overview.outlook.noSchedule");
}

/** Hinweis über der Kurve: was sie nicht zeigt */
export interface PlanHint {
  id: "hold" | "preceding";
  text: string;
}

/** Die Regelung hält, der Plan nicht; eine Strategie ohne Kurve geht vor */
export function hintsOf(outlook: AssetOutlook, pause: Reason | null, { t }: TextEnv): PlanHint[] {
  const hints: PlanHint[] = [];
  const planned = plannedMode(planOf(outlook)?.strategy, outlook.from);
  if (!pause && outlook.battery?.mode === "hold" && planned !== "hold")
    hints.push({ id: "hold", text: t(`${NS}.hint.hold`) });
  const first = precedingCharge(outlook);
  if (first) {
    const key = first.note ? "precedingNote" : "preceding";
    const params = { name: t(first.name), note: first.note ? reasonText(first.note, t) : "" };
    hints.push({ id: "preceding", text: t(`${NS}.hint.${key}`, params) });
  }
  return hints;
}

/** Satz unter dem Ladestand ohne Kurve; `null`, wenn Zeitleisten stehen oder die Regelung eingreift */
export function selfText(outlook: AssetOutlook, pause: Reason | null, t: Translate): string | null {
  if (outlook.strategies.length === 0) return t(`${NS}.self.noStrategy`);
  const planned = outlook.strategies.some((strategy) => strategy.slots.length > 0);
  const normal = !pause && (outlook.battery?.mode ?? "normal") === "normal";
  return normal && !planned ? t(`${NS}.self.noPlan`) : null;
}

/** Unten links: Name der Strategie; gehen mehrere in den Plan ein, ihre Zahl */
export function sourceText(outlook: AssetOutlook, t: Translate): string {
  const { strategies } = outlook;
  const plan = planOf(outlook);
  const several = plan ? precedingCharge(outlook) !== null : strategies.length > 1;
  if (several) return t(`${NS}.strategies`, { count: strategies.length });
  const strategy = plan?.strategy ?? strategies[0];
  return strategy ? t(strategy.name) : "";
}

/** Wert unter der Grafik */
export interface PlanValue {
  id: "charge" | "level" | "demand" | "pv";
  label: string;
  value: string;
}

/** Netzladen, ein zum Plan passender Wert, Bedarf und PV */
export function valuesOf(plan: StoragePlan, outlook: AssetOutlook, env: TextEnv): PlanValue[] {
  const { t, locale } = env;
  const { demandWh, pvWh } = plan.storage;
  const end = earlyEnd(plan, outlook);
  const label = (key: string) =>
    end === null
      ? t(`${NS}.value.${key}`)
      : t(`${NS}.value.${key}Until`, { time: clockText(end, env) });
  return [
    { id: "charge", label: t(`${NS}.value.charge`), value: chargeValue(plan.storage, env) },
    { id: "level", ...levelValue(plan, outlook, env) },
    { id: "demand", label: label("demand"), value: energyText(demandWh, locale) },
    { id: "pv", label: label("pv"), value: energyText(pvWh, locale) },
  ];
}

function chargeValue({ gridWh, nextChargeAt }: OutlookStorage, { t, locale }: TextEnv): string {
  if (gridWh > 0) return energyText(gridWh, locale);
  return t(`${NS}.value.${nextChargeAt === null ? "none" : "later"}`);
}

/** Uhrzeit in einer Beschriftung: „0 Uhr“, sonst „14:30“ */
function clockText(ts: number, { t, timezone }: TextEnv): string {
  const time = timeOfDay(ts, timezone);
  return time === "00:00" ? t("view-overview.outlook.plan.midnight") : time;
}

/** „Lädt bis“, „Hält“, Stand am Ende eines kürzeren Plans, „Reserve ab“ oder „Tiefststand“ */
function levelValue(plan: StoragePlan, outlook: AssetOutlook, env: TextEnv) {
  const { t, locale, timezone } = env;
  const { storage } = plan;
  const value = (key: string, text: string) => ({ label: t(`${NS}.value.${key}`), value: text });
  if (storage.gridWh > 0) return value("target", socText(targetOf(plan), locale));
  if (storage.holdMs > 0) return value("hold", `${hoursText(storage.holdMs)} h`);
  const end = earlyEnd(plan, outlook);
  if (end !== null) {
    const label = t(`${NS}.value.levelAt`, { time: clockText(end, env) });
    return { label, value: socText(socAt(storage, end), locale) };
  }
  const reserve = reserveAt(storage);
  if (reserve === null) return value("lowest", socText(lowestOf(storage).value, locale));
  const now = reserve <= outlook.from;
  return value("reserve", now ? t("view-overview.outlook.now") : timeOfDay(reserve, timezone));
}

/** Punkt mit dem niedrigsten Ladestand, bei gleichen der erste */
export function lowestOf({ soc }: Pick<OutlookStorage, "soc">) {
  return soc.reduce((low, point) => (point.value < low.value ? point : low));
}

/** `2:30` aus ms */
function hoursText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
