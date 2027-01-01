// Handschaltungen der Verbraucher: Ereignis aus commands.ts → Modus mit Ablauf, behalten oder
// zurückschalten; im dry-run nur ins Protokoll (im Schattenbetrieb schaltet evcc)
import type { Clock } from "@voltgate/sdk";
import { timeOfDay } from "@voltgate/sdk/internal";
import type { CycleInputs, Decision, ManualOverride, Reason } from "@voltgate/sdk/schema";
import type { ExternalChange } from "../devices/commands.js";
import type { CoreLogger } from "../logger.js";
import { reason } from "./allocator.js";
import type { ControlConsumer } from "./consumers.js";
import type { ControlStore } from "./control-store.js";
import type { DecisionLog } from "./decision-log.js";
import {
  applyReverts,
  expired,
  handleManual,
  type Action,
  type ManualOutcome,
} from "./manual-override.js";
import { HOLD_AFTER_MODE_MS, type CommandWriter } from "./write.js";

/** Datenpunkt des Zustands je Art */
const STATE_KEY: Record<ControlConsumer["kind"], string> = {
  switch: "switch@1/on",
  charger: "charger@1/enabled",
  meter: "",
};

/** Ladestrom einer Wallbox: Eine Änderung am Gerät gilt während der Handschaltung „An“ */
const CURRENT_KEY = "charger@1/current";

export interface ManualDeps {
  store: ControlStore;
  writer: CommandWriter;
  log: DecisionLog;
  clock: Clock;
  logger: CoreLogger;
  consumers: () => ControlConsumer[];
  /** Eingangswerte und Nummer des letzten Zyklus (für den Protokolleintrag) */
  last: () => { cycle: number; inputs: CycleInputs };
  changed: () => void;
  /** Zeitzone des Hauses */
  timezone: () => string;
  /** Gemeldeter Ladestrom einer Wallbox [A]; `null` ohne gültigen Wert */
  chargerCurrent: (device: string) => number | null;
}

export class ManualSwitches {
  private reverts = new Map<string, Action>();

  constructor(private readonly deps: ManualDeps) {}

  /** Handschaltung am Gerät bzw. neuer Ladestrom */
  onChange(change: ExternalChange): void {
    if (`${change.capability}/${change.key}` === CURRENT_KEY) this.onCurrent(change);
    else this.onSwitch(change);
  }

  /** Strom am Gerät geändert: neue Obergrenze einer laufenden Handschaltung „An“, sonst ohne Folgen */
  private onCurrent(change: ExternalChange): void {
    const consumer = this.deps
      .consumers()
      .find((each) => each.kind === "charger" && each.node.device === change.device);
    if (consumer?.manual?.mode !== "on" || typeof change.to !== "number") return;
    if (this.deps.store.settings().dryRun) return;
    const { id } = consumer.node;
    this.deps.store.setManual(id, { ...consumer.manual, current: change.to });
    this.deps.logger.info("manual current", { consumer: id, current: change.to });
    this.deps.changed();
  }

  private onSwitch(change: ExternalChange): void {
    const consumer = this.consumerOf(change);
    if (!consumer || typeof change.to !== "boolean") return;
    const dryRun = this.deps.store.settings().dryRun;
    const why = dryRun ? reason("manualDryRun") : this.handle(consumer, change.to);
    this.record(consumer, change.to, why, dryRun);
    this.deps.changed();
  }

  /** Ein gesetzter Modus beendet eine offene Rückschaltung */
  cancel(id: string): void {
    this.reverts.delete(id);
  }

  /** Handschaltungen mit abgelaufenem `until` beenden */
  expire(now: number): void {
    for (const consumer of this.deps.consumers()) {
      if (!consumer.manual || !expired(consumer.manual, now)) continue;
      this.deps.store.setManual(consumer.node.id, null);
      this.deps.logger.info("manual override expired", { consumer: consumer.node.id });
    }
  }

  /** `ignore`: Entscheidungen zum Zurückschalten (nur erreichbare), bis das Gerät den Zustand meldet */
  revert(
    decisions: readonly Decision[],
    isOn: (id: string) => boolean,
    reachable: (id: string) => boolean,
  ): Decision[] {
    const result = applyReverts(decisions, this.reverts, isOn, reachable);
    this.reverts = result.open;
    return result.decisions;
  }

  private handle(consumer: ControlConsumer, on: boolean): Reason {
    const now = this.deps.clock.now();
    const { onManual: policy, expireAt } = consumer.params;
    const id = consumer.node.id;
    const lastRevert = this.deps.store.revertTimes().get(id) ?? null;
    const timezone = this.deps.timezone();
    const input = { policy, current: consumer.manual, on, now, expireAt, timezone, lastRevert };
    this.deps.writer.hold(id, on ? "on" : "off", now + HOLD_AFTER_MODE_MS);
    return this.apply(consumer, handleManual(input), now);
  }

  private apply(consumer: ControlConsumer, outcome: ManualOutcome, now: number): Reason {
    const { id } = consumer.node;
    if (outcome.kind === "revert") {
      this.reverts.set(id, outcome.action);
      const known = this.deps.consumers().map((consumer) => consumer.node.id);
      this.deps.store.setRevertTime(id, now, known);
      return reason("manualIgnored");
    }
    const override = outcome.kind === "set" ? this.withCurrent(consumer, outcome.override) : null;
    this.deps.store.setManual(id, override);
    if (outcome.kind === "clear") return reason("manualEnded");
    const { until } = outcome.override;
    if (until === null) return reason("manualKeep");
    const time = timeOfDay(until, this.deps.timezone());
    if (!outcome.limited) return reason("manualExpire", { time });
    this.deps.logger.warn("manual revert limit", { consumer: id, policy: "ignore" });
    return reason("manualRevertLimit", { time });
  }

  /** Wallbox „An“: Der am Gerät eingestellte Strom gilt als Obergrenze (→ ADR-015) */
  private withCurrent({ kind, node }: ControlConsumer, override: ManualOverride): ManualOverride {
    if (kind !== "charger" || override.mode !== "on" || !node.device) return override;
    const current = this.deps.chargerCurrent(node.device);
    return current === null ? override : { ...override, current };
  }

  private record(consumer: ControlConsumer, on: boolean, why: Reason, dryRun: boolean): void {
    const id = consumer.node.id;
    const action = on ? "on" : "off";
    this.deps.logger.info("manual switch", { consumer: id, to: action, reason: why.key, dryRun });
    const { cycle, inputs } = this.deps.last();
    const decisions = [{ consumer: id, action, changed: true, reason: why } satisfies Decision];
    this.deps.log.add({
      cycle,
      ts: this.deps.clock.now(),
      dryRun,
      inputs,
      directives: [],
      batteries: [],
      decisions,
    });
  }

  private consumerOf(change: ExternalChange): ControlConsumer | undefined {
    const key = `${change.capability}/${change.key}`;
    return this.deps
      .consumers()
      .find(
        (consumer) => consumer.node.device === change.device && STATE_KEY[consumer.kind] === key,
      );
  }
}
