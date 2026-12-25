// Gelernte Ladeleistung aus dem Netz je Speicher: gleitender Mittelwert der gemessenen Ladeleistung,
// solange der Speicher `charge` meldet, unter 90 % liegt und die PV (fast) nichts liefert, damit
// PV-Laden nicht mitzählt. Gelernt ab 20 Proben; im KV höchstens alle 5 min und beim Stoppen.
import {
  readingOf,
  valueOf,
  type AddonKv,
  type Logger,
  type StrategyImage,
} from "@voltgate/sdk/worker";

const KV_KEY = "chargePower";
const SAVE_EVERY_MS = 5 * 60_000;
/** Gewicht einer neuen Probe im gleitenden Mittelwert */
const ALPHA = 0.1;
/** Ab so vielen Proben gilt der Wert als gelernt */
export const LEARNED_SAMPLES = 20;
/** Darüber lädt ein Speicher oft schon langsamer (Konstantspannung) */
const MAX_SOC = 90;
/** Ladeleistung, ab der eine Probe zählt [W] */
const MIN_POWER_W = 100;
/** PV-Leistung, ab der keine Probe zählt [W] */
const MAX_PV_W = 100;
/** Logzeile bei mehr als 10 % Abweichung vom zuletzt geloggten Wert */
const LOG_DEVIATION = 0.1;

export interface LearnedPower {
  watts: number;
  samples: number;
}

export class ChargePowerStore {
  private values = new Map<string, LearnedPower>();
  private readonly logged = new Map<string, number>();
  private kv: AddonKv | undefined;
  private savedAt = -Infinity;
  private dirty = false;

  async load(kv: AddonKv): Promise<void> {
    this.kv = kv;
    const stored = await kv.get<Record<string, LearnedPower>>(KV_KEY);
    this.values = new Map(Object.entries(stored ?? {}));
  }

  /** Nimmt eine Probe, wenn der Speicher gerade aus dem Netz lädt */
  observe(image: StrategyImage, node: string, logger: Logger): void {
    const watts = gridChargePower(image, node);
    if (watts === null) return;
    const previous = this.values.get(node);
    const next = previous
      ? { watts: previous.watts + ALPHA * (watts - previous.watts), samples: previous.samples + 1 }
      : { watts, samples: 1 };
    this.values.set(node, next);
    this.dirty = true;
    this.logChange(node, logger);
  }

  /** Gelernte Ladeleistung [W]; vor 20 Proben `null` */
  learned(node: string): number | null {
    const value = this.values.get(node);
    return value && value.samples >= LEARNED_SAMPLES ? value.watts : null;
  }

  powerOf(node: string, fallback: number): number {
    return this.learned(node) ?? fallback;
  }

  /** Speichert höchstens alle 5 min, nur nach neuen Proben */
  async save(now: number): Promise<void> {
    if (!this.dirty || now - this.savedAt < SAVE_EVERY_MS) return;
    this.savedAt = now;
    await this.flush();
  }

  /** Speichert sofort (beim Stoppen) */
  async flush(): Promise<void> {
    if (!this.kv) return;
    await this.kv.set(KV_KEY, Object.fromEntries(this.values));
    this.dirty = false;
  }

  /** Beim ersten gelernten Wert und bei mehr als 10 % Abweichung (`changeLog` prüft nur Gleichheit) */
  private logChange(node: string, logger: Logger): void {
    const watts = this.learned(node);
    if (watts === null) return;
    const last = this.logged.get(node);
    if (last !== undefined && Math.abs(watts - last) <= last * LOG_DEVIATION) return;
    this.logged.set(node, watts);
    logger.info("charge power learned", { storage: node, watts: Math.round(watts) });
  }
}

/** Gemessene Ladeleistung [W] beim Netzladen ohne PV, sonst `null` */
function gridChargePower(image: StrategyImage, node: string): number | null {
  const mode = readingOf(image, node, "battery.control@1", "mode");
  if (mode?.quality !== "good" || mode.value !== "charge") return null;
  const soc = valueOf(image, node, "battery@1", "soc");
  const power = valueOf(image, node, "battery@1", "power");
  if (soc === null || soc >= MAX_SOC || power === null || -power <= MIN_POWER_W) return null;
  return pvPower(image) < MAX_PV_W ? -power : null;
}

/** Summe der PV-Knoten [W]; ein PV-Knoten ohne guten Wert zählt als unbekannt (unendlich) */
function pvPower(image: StrategyImage): number {
  return image.nodes
    .filter((node) => node.type === "producer")
    .reduce(
      (sum, node) => sum + (valueOf(image, node.id, "meter.power@1", "power") ?? Infinity),
      0,
    );
}
