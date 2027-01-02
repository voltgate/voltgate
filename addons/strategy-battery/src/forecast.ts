// Strategie `forecast` („Netzladen nach Prognose“): lädt den Speicher in den günstigsten Viertelstunden
// gerade so weit aus dem Netz, dass er den erwarteten Bedarf der nächsten Stunden deckt, und lässt
// Platz für PV-Überschuss (Planung rein in forecast-plan.ts). Der Plan entsteht jeden Zyklus neu.
// Ohne Laden gibt sie ausdrücklich `normal` vor (sofortiges Ende statt 60 s Haltezeit im Core); fehlt
// eine Eingabe, nie Netzladen (→ ADR-015). Das Verbrauchsprofil lädt im Hintergrund. Halten, solange
// ein Verbraucher läuft, macht der Core am Speicher (→ ADR-039); hier hält nur der Plan. Zwischen
// `hold` und `normal` wechselt sie nur zur Viertelstunde (`QuarterMode`). Netzladen endet erst, wenn
// das Ziel erreicht ist und der Plan für die Viertelstunde nichts mehr vorsieht (`nextHysteresis`).
import {
  LoadProfile,
  QUARTER_MS,
  readingOf,
  storageOf,
  timeOfDay,
  valueOf,
  type AddonContext,
  type Directive,
  type LoadProfileOptions,
  type Reason,
  type Strategy,
  type StrategyImage,
  type StrategyTargetInput,
} from "@voltgate/sdk/worker";
import { ChargePowerStore } from "./charge-power.js";
import { DIRECTIVE_TTL_MS } from "./directive.js";
import { forecastConfigOf, profileKeys, type ForecastConfig } from "./forecast-config.js";
import { forecastOutlook } from "./forecast-outlook.js";
import {
  chargePeak,
  planForecast,
  servedGaps,
  type ForecastInput,
  type ForecastPlan,
} from "./forecast-plan.js";
import { dayText } from "./forecast-time.js";
import { PlanLog } from "./plan-log.js";

const NS = "strategy-battery.forecast.reason";
/** Weniger Tage mit Verlauf: keine Planung */
export const MIN_HISTORY_DAYS = 3;
/** Halbwertszeit des Profilgewichts in Tagen */
const HALF_LIFE_DAYS = 7;
/** Höchstzahl gehaltener Profile (je Schlüsselsatz und Tage) */
const MAX_PROFILES = 4;
/** Netzladen beginnt erst, wenn der Plan jetzt so viel der Kapazität aus dem Netz einlagert */
const START_SHARE = 0.01;
/**
 * Für so kurze Reste der Viertelstunde plant die Rechnung nichts mehr (`MIN_STEP_WH`), und nach einem
 * `normal` sperrt der Core `charge` genauso lange: Lädt die nächste, lädt der Speicher durch
 */
const BRIDGE_MS = 60_000;

/** Fehlende Eingabe; `key` unter `reason.*` bzw. `outlook.*` */
export interface Missing {
  key: "noTariff" | "noForecast" | "noSoc" | "noCapacity" | "loading" | "loadFailed" | "tooLittle";
  params?: Record<string, number>;
}

/** Alle Eingaben da, Plan gerechnet */
export interface Ready {
  ok: true;
  config: ForecastConfig;
  /** Eingaben der Rechnung (fürs Log) */
  input: ForecastInput;
  plan: ForecastPlan;
  capacityWh: number;
  /** Energie im Speicher jetzt [Wh] */
  energyWh: number;
  /** Gelernte Ladeleistung [W] oder `null` */
  learned: number | null;
}

export type Prepared = Ready | { ok: false; config: ForecastConfig; missing: Missing };

/** Hysterese des Netzladens je Speicher, gilt bis zum Ende der Viertelstunde */
interface Hysteresis {
  quarter: number;
  /** Energie, bis zu der geladen wird, PV eingerechnet [Wh]; rückt nach, solange der Plan lädt */
  targetWh: number;
  charging: boolean;
  /** Netzladen in dieser Viertelstunde beendet, kein neuer Start */
  done: boolean;
}

/** Festgelegter Modus ohne Netzladen je Speicher, gilt bis zum Ende der Viertelstunde */
interface QuarterMode {
  quarter: number;
  /** Config des Ziels; eine Änderung entscheidet neu */
  config: string;
  mode: "hold" | "normal";
  /** Grund beim Festlegen von `hold`; er gilt weiter, wenn der Plan kein Halten mehr vorsieht */
  reason: Reason | null;
}

export class ForecastStrategy implements Strategy {
  readonly chargePower = new ChargePowerStore();
  private readonly profiles = new Map<string, LoadProfile>();
  /** Anteil an Bedarf und PV je Speicher aus dem letzten Zyklus */
  private readonly shares = new Map<string, number>();
  private readonly hysteresis = new Map<string, Hysteresis>();
  private readonly quarterModes = new Map<string, QuarterMode>();
  private readonly planLog = new PlanLog();

  async evaluate(
    image: StrategyImage,
    targets: StrategyTargetInput[],
    now: number,
    ctx: AddonContext,
  ): Promise<Directive[]> {
    const storages = targets.filter((target) => target.type === "storage");
    this.updateShares(image, storages);
    const directives = storages
      .map((target) => this.evaluateTarget(image, target, now, ctx))
      .filter((directive): directive is Directive => directive !== null);
    await this.chargePower.save(now);
    return directives;
  }

  /** Geplante Netzlade-Viertelstunden aus `target.config`; ändert keinen Zustand (Profil laden erlaubt) */
  outlook(target: StrategyTargetInput, image: StrategyImage, now: number, ctx: AddonContext) {
    return forecastOutlook(this.prepare(image, target, now, ctx), now, image.timezone);
  }

  /** Eingaben prüfen und planen; ohne Schreibzugriff auf Hysterese und gelernte Werte */
  prepare(
    image: StrategyImage,
    target: StrategyTargetInput,
    now: number,
    ctx: AddonContext,
  ): Prepared {
    const config = forecastConfigOf(target.config);
    const profile = this.profileFor(image, target.node, config, now, ctx);
    const missing = missingOf(image, target.node, now, profile);
    if (missing) return { ok: false, config, missing };
    return this.ready(image, target.node, now, config, profile.profile);
  }

  /** Plan mit allen Eingaben; Anteil und gelernte Ladeleistung nur gelesen */
  private ready(
    image: StrategyImage,
    node: string,
    now: number,
    config: ForecastConfig,
    profile: LoadProfile,
  ): Ready {
    const storage = storageOf(image, node);
    const capacityWh = storage.capacityWh ?? 0;
    const soc = valueOf(image, node, "battery@1", "soc") ?? 0;
    const learned = this.chargePower.learned(node);
    const input: ForecastInput = {
      ...{ now, tariff: image.tariff?.slots ?? [], forecast: image.forecast?.slots ?? [] },
      ...{ demandAt: (ts: number) => profile.powerAt(ts), share: this.shares.get(node) ?? 1 },
      ...{ capacityWh, soc, reserveSoc: storage.reserveSoc, maxSoc: config.maxSoc },
      ...{ chargePowerW: learned ?? storage.chargePower, saveForLater: config.saveForLater },
    };
    const energyWh = (soc / 100) * capacityWh;
    return { ok: true, config, input, plan: planForecast(input), capacityWh, energyWh, learned };
  }

  private evaluateTarget(
    image: StrategyImage,
    target: StrategyTargetInput,
    now: number,
    ctx: AddonContext,
  ): Directive | null {
    // Ohne gemeldeten Modus lehnt der Core `battery-mode` ab
    if (!readingOf(image, target.node, "battery.control@1", "mode")) return null;
    this.chargePower.observe(image, target.node, ctx.logger);
    const prepared = this.prepare(image, target, now, ctx);
    this.planLog.write(target.node, prepared, now, ctx.logger);
    const until = now + DIRECTIVE_TTL_MS;
    if (!prepared.ok) return this.withoutPlan(target.node, prepared.missing, until);
    if (this.charging(target.node, prepared, now, ctx)) {
      return this.chargeDirective(target, prepared, image, until);
    }
    return this.holdOrNormal(target, prepared, now, image.timezone);
  }

  /** Eine Eingabe fehlt: `normal`, danach entscheidet der Plan neu */
  private withoutPlan(node: string, missing: Missing, until: number): Directive {
    this.hysteresis.delete(node);
    this.quarterModes.delete(node);
    return normal(node, until, missingReason(missing));
  }

  /**
   * `hold`, wenn der Plan jetzt Halten vorsieht, sonst `normal`. Die erste Entscheidung gilt bis zum
   * Ende der Viertelstunde, damit ein schwankender Plan den Speicher nicht ständig umschaltet.
   */
  private holdOrNormal(
    target: StrategyTargetInput,
    { plan }: Ready,
    now: number,
    timezone: string,
  ): Directive {
    const { node } = target;
    const until = now + DIRECTIVE_TTL_MS;
    const saved = savedFor(plan, timezone);
    const { mode, reason, quarter } = this.quarterMode(target, now, saved);
    const end = quarter + QUARTER_MS;
    if (mode === "normal") return normal(node, until, normalReason(plan, timezone, end));
    const why = saved ?? reason ?? normalReason(plan, timezone, end);
    return { target: node, kind: "battery-mode", value: "hold", until, reason: why };
  }

  private quarterMode(target: StrategyTargetInput, now: number, saved: Reason | null): QuarterMode {
    const quarter = quarterOf(now);
    const config = JSON.stringify(target.config);
    const known = this.quarterModes.get(target.node);
    if (known?.quarter === quarter && known.config === config) return known;
    const next: QuarterMode = { quarter, config, mode: saved ? "hold" : "normal", reason: saved };
    this.quarterModes.set(target.node, next);
    return next;
  }

  /** Lädt der Speicher jetzt aus dem Netz? Merkt sich den Stand und loggt ein nachrückendes Ziel */
  private charging(node: string, prepared: Ready, now: number, ctx: AddonContext): boolean {
    const known = this.hysteresis.get(node);
    const next = nextHysteresis(known, prepared, now);
    this.hysteresis.set(node, next);
    if (known?.charging && next.charging && next !== known)
      this.planLog.retarget(node, prepared, known.targetWh, next.targetWh, ctx.logger);
    return next.charging;
  }

  private chargeDirective(
    target: StrategyTargetInput,
    prepared: Ready,
    image: StrategyImage,
    until: number,
  ): Directive {
    const targetWh = this.hysteresis.get(target.node)?.targetWh ?? prepared.energyWh;
    const soc = Math.round((targetWh / prepared.capacityWh) * 100);
    const reason = chargeReason(prepared.plan, soc, image.timezone);
    return { target: target.node, kind: "battery-mode", value: "charge", until, reason };
  }

  /** Anteil nach Kapazität über alle Speicher mit Ziel dieser Strategie (ohne Kapazität kein Anteil) */
  private updateShares(image: StrategyImage, targets: readonly StrategyTargetInput[]): void {
    const capacities = targets
      .map((target) => ({ node: target.node, wh: storageOf(image, target.node).capacityWh }))
      .filter((entry): entry is { node: string; wh: number } => entry.wh !== null);
    const total = capacities.reduce((sum, entry) => sum + entry.wh, 0);
    this.shares.clear();
    for (const entry of capacities) this.shares.set(entry.node, entry.wh / total);
  }

  /** Profil je Schlüsselsatz und Tagen; lädt im Hintergrund, höchstens eine Abfrage zur Zeit */
  private profileFor(
    image: StrategyImage,
    node: string,
    config: ForecastConfig,
    now: number,
    ctx: AddonContext,
  ) {
    const options: LoadProfileOptions = {
      ...{ days: config.historyDays, halfLifeDays: HALF_LIFE_DAYS, splitWeekend: true },
      keys: profileKeys(image, node),
    };
    const key = JSON.stringify([options.days, options.keys]);
    const profile = this.profiles.get(key) ?? new LoadProfile();
    this.profiles.delete(key);
    this.profiles.set(key, profile);
    for (const old of [...this.profiles.keys()].slice(0, -MAX_PROFILES)) this.profiles.delete(old);
    const busy = [...this.profiles.values()].some((entry) => entry.loading);
    if (!busy) profile.request(ctx, now, image.timezone, options);
    return { ready: profile.ready(image.timezone, options), profile };
  }
}

/** Fehlende Eingabe in der Reihenfolge Tarif, Prognose, Ladestand, Kapazität, Verlauf */
function missingOf(
  image: StrategyImage,
  node: string,
  now: number,
  { ready, profile }: { ready: boolean; profile: LoadProfile },
): Missing | null {
  if (!image.tariff?.slots.some((slot) => slot.end > now)) return { key: "noTariff" };
  if (!image.forecast?.slots.some((slot) => slot.end > now)) return { key: "noForecast" };
  if (valueOf(image, node, "battery@1", "soc") === null) return { key: "noSoc" };
  if (storageOf(image, node).capacityWh === null) return { key: "noCapacity" };
  // Nach einem Fehler versucht es `LoadProfile` erst nach einer Stunde erneut
  if (!ready) return { key: profile.failed && !profile.loading ? "loadFailed" : "loading" };
  const days = profile.daysWithData;
  if (days < MIN_HISTORY_DAYS) return { key: "tooLittle", params: { days, min: MIN_HISTORY_DAYS } };
  return null;
}

/** Beginn der laufenden Viertelstunde */
const quarterOf = (now: number) => Math.floor(now / QUARTER_MS) * QUARTER_MS;

/**
 * Hysterese des Netzladens: Start erst, wenn der Plan jetzt mindestens 1 % der Kapazität aus dem Netz
 * einlagert, Ziel = Ladestand am Ende des Ladens samt PV. Bis zum Ziel lädt der Speicher weiter, auch
 * wenn der Plan inzwischen weniger vorsieht. Am Ziel rückt es nach, solange der Plan lädt; sonst endet
 * das Laden und beginnt in dieser Viertelstunde nicht erneut. Am Übergang in eine Viertelstunde mit
 * Netzladen gibt es weder eine Schwelle noch eine Pause.
 */
function nextHysteresis(known: Hysteresis | undefined, ready: Ready, now: number): Hysteresis {
  const quarter = quarterOf(now);
  const planned = ready.plan.quarters[0]?.chargeWh ?? 0;
  const same = known?.quarter === quarter;
  const start = { quarter, targetWh: chargePeak(ready.plan), charging: true, done: false };
  const idle = { quarter, targetWh: ready.energyWh, charging: false, done: false };
  if (!known?.charging || known.quarter < quarter - QUARTER_MS) {
    if (same && known.done) return known;
    return planned > 0 && planned >= ready.capacityWh * START_SHARE ? start : idle;
  }
  if (same && ready.energyWh < known.targetWh) return known;
  if (planned > 0) return start;
  if (same && bridges(ready.plan, quarter + QUARTER_MS - now)) return known;
  return { ...idle, done: same };
}

/** Kurzer Rest der Viertelstunde, und der Plan lädt in der nächsten */
function bridges(plan: ForecastPlan, restMs: number): boolean {
  return restMs < BRIDGE_MS && (plan.quarters[1]?.chargeWh ?? 0) > 0;
}

/** „Aufheben für 19:00 (34,0 ct statt 18,4 ct)“, wenn der Plan jetzt Halten vorsieht */
function savedFor(plan: ForecastPlan, timezone: string): Reason | null {
  const served = plan.quarters[0]?.hold ? servedNow(plan, "hold", timezone) : null;
  if (!served) return null;
  return { key: `${NS}.saved${served.day}`, params: { time: served.from, ...served.prices } };
}

function missingReason(missing: Missing): Reason {
  return { ...missing, key: `${NS}.${missing.key}` };
}

function normal(node: string, until: number, reason: Reason): Directive {
  return { target: node, kind: "battery-mode", value: "normal", until, reason };
}

/** Grund aus dem Plan; sieht er schon jetzt Halten oder Laden vor, gilt `normal` bis `quarterEnd` */
function normalReason(plan: ForecastPlan, timezone: string, quarterEnd: number): Reason {
  const [current] = plan.quarters;
  if (current && (current.hold || current.chargeWh > 0))
    return { key: `${NS}.heldNormal`, params: { time: timeOfDay(quarterEnd, timezone) } };
  if (plan.stats.reason) return { key: `${NS}.${plan.stats.reason}` };
  const first = plan.quarters.find((quarter) => quarter.chargeWh > 0 || quarter.hold);
  const from = current?.start ?? 0;
  const { day, time } = dayText(first?.start ?? from, from, timezone);
  return { key: `${NS}.${first?.hold ? "plannedHold" : "planned"}${day}`, params: { time } };
}

/** „Netzladen bis 64 % für 19:00–22:00 (18,4 ct statt 34,0 ct)“; ohne Zuordnung nur das Ziel */
function chargeReason(plan: ForecastPlan, soc: number, timezone: string): Reason {
  const charging = (plan.quarters[0]?.chargeWh ?? 0) > 0;
  const served = charging ? servedNow(plan, "charge", timezone) : null;
  if (!served) return { key: `${NS}.chargeHeld`, params: { soc } };
  return {
    key: `${NS}.charge${served.day}`,
    params: { soc, from: served.from, to: served.to, ...served.prices },
  };
}

/** Lücken, für die die laufende Viertelstunde lädt bzw. hält: Tag, Zeitraum und mittlerer Preis */
function servedNow(plan: ForecastPlan, kind: "charge" | "hold", timezone: string) {
  const gaps = servedGaps(plan, kind);
  const [now] = plan.quarters;
  if (gaps.length === 0 || !now || now.price === null) return null;
  const wh = gaps.reduce((sum, gap) => sum + gap.wh, 0);
  const versus = gaps.reduce((sum, gap) => sum + gap.wh * (gap.price ?? 0), 0) / wh;
  const { day, time } = dayText(gaps[0].start, now.start, timezone);
  return {
    ...{ day, from: time, to: timeOfDay(gaps[gaps.length - 1].end, timezone) },
    prices: { price: round1(now.price), versus: round1(versus) },
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
