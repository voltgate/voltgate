// Netzladen im Log bei `info` (→ ADR-038): je Speicher eine Zeile beim Beginn mit Grund und eine beim Ende
// mit Ursache, Dauer und Energie aus Netz und PV, auch wenn es in der App des Herstellers gestartet
// wurde. Es beginnt, wenn im Modus `charge` wirklich Leistung fließt, und endet mit dem Modus. Ohne
// gültige Messwerte bleibt es offen; solche Zeiten und lange Lücken zählen nicht zur Energie.
import type { BatteryDecision, Reason, SiteNode } from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";
import type { LastModeChange } from "./battery.js";
import { chargingStorages, reportedMode } from "./charge-limit.js";
import { gridNode, LAST_POWER_MS } from "./cycle.js";
import { reasonFields } from "./cycle-log.js";
import { goodNumberOf, type ProcessImage } from "./process-image.js";

/**
 * So lange nach einem gesendeten `normal` beginnt kein Netzladen „von außen“: Zum Aufwecken aus `hold`
 * lädt ein LG ESS kurz aus dem Netz
 */
const WAKE_UP_MS = 60_000;
const MS_PER_HOUR = 3_600_000;
/** Ursache bzw. Grund, wenn voltgate nichts veranlasst hat */
const EXTERNAL = "external";

export interface GridChargeInput {
  nodes: readonly SiteNode[];
  image: ProcessImage;
  batteries: readonly BatteryDecision[];
  /** Grund der Pause der Regelung, sonst `null` */
  pause: Reason | null;
  /** Zuletzt gesendeter Modus je Speicher */
  lastSent: ReadonlyMap<string, LastModeChange>;
}

/** Ladeleistung und ihr Anteil aus dem Netz [W] */
interface Sample {
  ts: number;
  batteryW: number;
  gridW: number;
}

interface Run {
  since: number;
  batteryWh: number;
  gridWh: number;
  last: Sample | null;
  soc: number | null;
  /** Grund der ersten Entscheidung, die das Netzladen beendet */
  cause: string | null;
}

export class GridChargeLog {
  private readonly runs = new Map<string, Run>();
  /** Gründe für `charge` im vorigen Zyklus: Die Leistung folgt der Entscheidung, auch wenn sie jetzt endet */
  private wishes = new Map<string, Reason>();

  constructor(private readonly logger: CoreLogger) {}

  /** Je Zyklus, auch im Schattenbetrieb und während einer Pause */
  update(input: GridChargeInput): void {
    const { nodes, image } = input;
    const samples = samplesOf(nodes, image);
    for (const [id, run] of this.runs) this.advance(id, run, samples.get(id) ?? null, input);
    for (const [id, sample] of samples) if (!this.runs.has(id)) this.begin(id, sample, input);
    const wishes = input.batteries.filter((battery) => battery.mode === "charge");
    this.wishes = new Map(wishes.map(({ storage, reason }) => [storage, reason]));
  }

  /** Alle offenen mit dieser Ursache abschließen (Beenden) */
  finish(cause: string): void {
    for (const [id, run] of this.runs) this.end(id, run, run.last?.ts ?? run.since, cause);
  }

  private begin(id: string, sample: Sample, { image, batteries, lastSent }: GridChargeInput) {
    const decision = decisionOf(batteries, id);
    const ending = decision && decision.mode !== "charge" ? decision.reason.key : null;
    const wanted = decision && !ending ? decision.reason : this.wishes.get(id);
    const sent = lastSent.get(id);
    if (!wanted && sent?.mode === "normal" && image.ts - sent.at < WAKE_UP_MS) return;
    const soc = goodNumberOf(image, id, "battery@1", "soc");
    const run = { since: image.ts, batteryWh: 0, gridWh: 0, last: sample, soc };
    this.runs.set(id, { ...run, cause: wanted ? ending : null });
    const why = wanted ? reasonFields(wanted) : { reason: EXTERNAL };
    this.logger.info("grid charging started", { storage: id, soc: soc ?? undefined, ...why });
  }

  private advance(id: string, run: Run, sample: Sample | null, input: GridChargeInput): void {
    const { nodes, image, batteries } = input;
    addEnergy(run, image.ts);
    run.last = sample;
    run.soc = goodNumberOf(image, id, "battery@1", "soc") ?? run.soc;
    const decision = decisionOf(batteries, id);
    if (decision)
      run.cause = decision.mode === "charge" ? null : (run.cause ?? decision.reason.key);
    const mode = reportedMode(image, id);
    const removed = !nodes.some((node) => node.id === id);
    if (removed || (mode !== null && mode !== "charge"))
      this.end(id, run, image.ts, causeOf(id, run, input));
  }

  private end(id: string, run: Run, now: number, cause: string): void {
    this.runs.delete(id);
    const batteryWh = Math.round(run.batteryWh);
    const gridWh = Math.round(run.gridWh);
    this.logger.info("grid charging finished", {
      ...{ storage: id, soc: run.soc ?? undefined, cause },
      ...{ seconds: Math.round((now - run.since) / 1000), batteryWh, gridWh },
      pvWh: batteryWh - gridWh,
    });
  }
}

/** Entscheidung, sonst Pause der Regelung, sonst ein gesendetes `normal`, sonst von außen */
function causeOf(id: string, run: Run, { pause, lastSent }: GridChargeInput): string {
  if (run.cause !== null) return run.cause;
  if (pause) return pause.key;
  const sent = lastSent.get(id);
  return sent?.mode === "normal" && sent.at >= run.since ? "core.reason.batteryNormal" : EXTERNAL;
}

/** Energie seit dem letzten Zyklus mit dessen Leistung; lange Lücken zählen nicht */
function addEnergy(run: Run, now: number): void {
  if (!run.last) return;
  const elapsed = now - run.last.ts;
  if (elapsed > LAST_POWER_MS) return;
  run.batteryWh += (run.last.batteryW * elapsed) / MS_PER_HOUR;
  run.gridWh += (run.last.gridW * elapsed) / MS_PER_HOUR;
}

/**
 * Ladeleistung je Speicher, der aus dem Netz lädt; der Netzbezug verteilt sich auf mehrere nach ihrer
 * Ladeleistung. Ohne gültigen Netzwert keine Messung.
 */
function samplesOf(nodes: readonly SiteNode[], image: ProcessImage): Map<string, Sample> {
  const charging = chargingStorages(nodes, image);
  const grid = goodNumberOf(image, gridNode({ nodes })?.id ?? "", "meter.power@1", "power");
  const total = [...charging.values()].reduce((sum, power) => sum + power, 0);
  const share = grid === null || total === 0 ? 0 : Math.min(1, Math.max(0, grid) / total);
  return new Map(
    [...charging].map(([id, batteryW]) => [
      id,
      { ts: image.ts, batteryW: grid === null ? 0 : batteryW, gridW: batteryW * share },
    ]),
  );
}

const decisionOf = (batteries: readonly BatteryDecision[], id: string) =>
  batteries.find((battery) => battery.storage === id);
