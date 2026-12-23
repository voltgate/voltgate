// Regelzyklus bei `debug` (→ ADR-038): eine Zeile je Sache, verbunden über `cycle=<n>`.
// Eingangswerte samt Pause der Regelung (`cycle`), angewandte Vorgaben (`directive`), Entscheidung
// je Verbraucher (`decision`) und Speichermodus (`battery decision`); Begründungen als `reason` und
// `reason.<param>`. Fehlende Werte (`null`) erscheinen nicht.
import type { LogFields, Logger } from "@voltgate/sdk";
import type {
  AppliedDirective,
  BatteryDecision,
  CycleInputs,
  Decision,
  Reason,
} from "@voltgate/sdk/schema";
import type { NewEntry } from "./decision-log.js";

/** Schreibt alle Zeilen eines Zyklus; nur aufrufen, wenn `debug` aktiv ist */
export function logCycle(logger: Logger, entry: NewEntry, pause: Reason | null): void {
  const cycle = entry.cycle;
  const paused = pause ? reasonFields(pause, "pause") : {};
  logger.debug("cycle", { cycle, ...inputFields(entry.inputs), dryRun: entry.dryRun, ...paused });
  for (const directive of entry.directives)
    logger.debug("directive", directiveFields(cycle, directive));
  for (const decision of entry.decisions) logger.debug("decision", decisionFields(cycle, decision));
  for (const battery of entry.batteries)
    logger.debug("battery decision", batteryFields(cycle, battery));
}

/** `reason=<key>` und je Parameter `reason.<name>=<wert>` (Präfix wählbar) */
export function reasonFields(reason: Reason, prefix = "reason"): LogFields {
  const fields: LogFields = { [prefix]: reason.key };
  for (const [name, value] of Object.entries(reason.params ?? {}))
    fields[`${prefix}.${name}`] = value;
  return fields;
}

function inputFields(inputs: CycleInputs): LogFields {
  return {
    ...{ grid: value(inputs.grid), pv: value(inputs.pv) },
    battery: value(inputs.battery?.power),
    soc: value(inputs.battery?.soc),
    priorityUntilSoc: value(inputs.battery?.priorityUntilSoc),
    ...{ reserve: inputs.reserve, available: value(inputs.available) },
  };
}

function directiveFields(cycle: number, directive: AppliedDirective): LogFields {
  const { addon, strategy, target, kind } = directive;
  return {
    ...{ cycle, addon, strategy, target, kind, value: directive.value },
    until: new Date(directive.until).toISOString(),
    ...reasonFields(directive.reason),
  };
}

function decisionFields(cycle: number, decision: Decision): LogFields {
  const { consumer, action, value: current, phases, changed } = decision;
  const fields = { cycle, consumer, action, value: current, phases, changed };
  return { ...fields, ...reasonFields(decision.reason) };
}

function batteryFields(cycle: number, battery: BatteryDecision): LogFields {
  const { storage, mode, changed } = battery;
  return { cycle, storage, mode, changed, ...reasonFields(battery.reason) };
}

/** `null` und fehlende Werte ohne Feld */
const value = (raw: number | null | undefined): number | undefined => raw ?? undefined;
