// Regelzyklus bei `debug` (→ ADR-038): je Zyklus eine Zeile `cycle` mit Eingangswerten, Verbrauch,
// gemeldeten Speichermodi und der Pause der Regelung. Angewandte Vorgaben (`directive`), Entscheidungen je
// Verbraucher (`decision`) und Speichermodus (`battery decision`) nur, wenn sie sich ändern, und alle
// `FULL_STATE_MS` vollständig (`full=true`); fällt eines weg, steht `… ended` da. Alle Zeilen sind über
// `cycle=<n>` verbunden, es gilt die letzte davor. Begründungen als `reason` und `reason.<param>`, fehlende
// Werte (`null`) erscheinen nicht.
import type { LogFields, Logger } from "@voltgate/sdk";
import { liveConsumption } from "@voltgate/sdk/internal";
import type {
  AppliedDirective,
  BatteryDecision,
  CycleInputs,
  Decision,
  Reason,
  SiteNode,
} from "@voltgate/sdk/schema";
import { reportedMode } from "./charge-limit.js";
import type { NewEntry } from "./decision-log.js";
import { liveNodeOf, type ProcessImage } from "./process-image.js";

/** So oft steht der volle Stand im Log, auch ohne Wechsel */
export const FULL_STATE_MS = 15 * 60_000;

/** Zeile zu einer Sache (Vorgabe, Verbraucher, Speicher) */
interface StateLine {
  msg: string;
  /** Felder, die die Sache benennen; zusammen mit `msg` ihr Schlüssel */
  subject: LogFields;
  fields: LogFields;
  /** Verglichener Zustand */
  state: unknown;
  /** Immer schreiben (die Regelung hat etwas geändert) */
  changed: boolean;
}

/** Zuletzt geschriebener Zustand einer Sache */
type Written = Pick<StateLine, "msg" | "subject"> & { state: string };

/** Schreibt die Zeilen eines Zyklus; nur aufrufen, wenn `debug` aktiv ist, sonst `reset` */
export class CycleLog {
  private written = new Map<string, Written>();
  private fullAt: number | null = null;

  constructor(private readonly logger: Logger) {}

  write(
    entry: NewEntry,
    pause: Reason | null,
    image: ProcessImage,
    nodes: readonly SiteNode[],
  ): void {
    const full = this.fullAt === null || entry.ts - this.fullAt >= FULL_STATE_MS;
    if (full) this.fullAt = entry.ts;
    this.logger.debug("cycle", {
      ...{ cycle: entry.cycle, ...inputFields(entry.inputs), ...siteFields(image, nodes) },
      ...{ gridReserve: entry.inputs.reserve, available: value(entry.inputs.available) },
      ...{ dryRun: entry.dryRun, ...(pause && reasonFields(pause, "pause")) },
      ...(full && { full }),
    });
    this.writeStates(entry.cycle, linesOf(entry), full);
  }

  /** Nächster Zyklus wieder mit vollem Stand (`debug` war aus) */
  reset(): void {
    this.written.clear();
    this.fullAt = null;
  }

  private writeStates(cycle: number, lines: readonly StateLine[], full: boolean): void {
    const next = new Map<string, Written>();
    for (const { msg, subject, fields, state, changed } of lines) {
      const key = JSON.stringify([msg, subject]);
      const compared = JSON.stringify(state);
      next.set(key, { msg, subject, state: compared });
      if (full || changed || this.written.get(key)?.state !== compared)
        this.logger.debug(msg, { cycle, ...subject, ...fields });
    }
    for (const [key, { msg, subject }] of this.written)
      if (!next.has(key)) this.logger.debug(`${msg} ended`, { cycle, ...subject });
    this.written = next;
  }
}

function linesOf(entry: NewEntry): StateLine[] {
  return [
    ...entry.directives.map(directiveLine),
    ...entry.decisions.map(decisionLine),
    ...entry.batteries.map(batteryLine),
  ];
}

/** `reason=<key>` und je Parameter `reason.<name>=<wert>` (Präfix wählbar) */
export function reasonFields(reason: Reason, prefix = "reason"): LogFields {
  const fields: LogFields = { [prefix]: reason.key };
  for (const [name, value] of Object.entries(reason.params ?? {}))
    fields[`${prefix}.${name}`] = value;
  return fields;
}

/** Begründung für den Vergleich: reine Zahlen („noch 290 s“) zählen nicht als Wechsel */
function reasonState({ key, params = {} }: Reason): unknown {
  return [key, Object.entries(params).filter(([, param]) => typeof param !== "number")];
}

function inputFields(inputs: CycleInputs): LogFields {
  return {
    ...{ grid: value(inputs.grid), pv: value(inputs.pv) },
    battery: value(inputs.battery?.power),
    soc: value(inputs.battery?.soc),
    priorityUntilSoc: value(inputs.battery?.priorityUntilSoc),
  };
}

/** Verbrauch aus Netz, PV und Batterie (fehlt ohne einen dieser Werte) und gemeldete Speichermodi */
function siteFields(image: ProcessImage, nodes: readonly SiteNode[]): LogFields {
  const consumption = liveConsumption(nodes.map((node) => liveNodeOf(image, node)));
  const fields: LogFields = {
    consumption: consumption ? Math.round(consumption.value) : undefined,
  };
  for (const { id, type } of nodes)
    if (type === "storage") fields[`storage.${id}`] = value(reportedMode(image, id));
  return fields;
}

/** `until` rückt in jedem Zyklus weiter und zählt nicht als Wechsel */
function directiveLine(directive: AppliedDirective): StateLine {
  const { addon, strategy, target, kind, value: wanted, reason } = directive;
  const until = new Date(directive.until).toISOString();
  return {
    ...{ msg: "directive", subject: { addon, strategy, target } },
    fields: { kind, value: wanted, until, ...reasonFields(reason) },
    ...{ state: [kind, wanted, reasonState(reason)], changed: false },
  };
}

function decisionLine(decision: Decision): StateLine {
  const { consumer, action, value: current, phases, changed, reason } = decision;
  return {
    ...{ msg: "decision", subject: { consumer } },
    fields: { action, value: current, phases, changed, ...reasonFields(reason) },
    ...{ state: [action, current, phases, reasonState(reason)], changed },
  };
}

function batteryLine({ storage, mode, changed, reason }: BatteryDecision): StateLine {
  return {
    ...{ msg: "battery decision", subject: { storage } },
    fields: { mode, changed, ...reasonFields(reason) },
    ...{ state: [mode, reasonState(reason)], changed },
  };
}

/** `null` und fehlende Werte ohne Feld */
const value = <T>(raw: T | null | undefined): T | undefined => raw ?? undefined;
