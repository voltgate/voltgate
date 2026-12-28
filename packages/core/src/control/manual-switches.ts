// Handschaltungen der Verbraucher: Ereignis aus commands.ts → Modus mit Ablauf, behalten oder
// zurückschalten; im dry-run nur ins Protokoll (im Schattenbetrieb schaltet evcc)
import type { Clock } from "@voltgate/sdk";
import { timeOfDay } from "@voltgate/sdk/internal";
import type { CycleInputs, Decision, Reason } from "@voltgate/sdk/schema";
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
}

export class ManualSwitches {
  private reverts = new Map<string, Action>();

  constructor(private readonly deps: ManualDeps) {}

  /** Handschaltung am Gerät */
  onChange(change: ExternalChange): void {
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
    return this.apply(id, handleManual(input), now);
  }

  private apply(id: string, outcome: ManualOutcome, now: number): Reason {
    if (outcome.kind === "revert") {
      this.reverts.set(id, outcome.action);
      const known = this.deps.consumers().map((consumer) => consumer.node.id);
      this.deps.store.setRevertTime(id, now, known);
      return reason("manualIgnored");
    }
    this.deps.store.setManual(id, outcome.kind === "set" ? outcome.override : null);
    if (outcome.kind === "clear") return reason("manualEnded");
    const { until } = outcome.override;
    if (until === null) return reason("manualKeep");
    const time = timeOfDay(until, this.deps.timezone());
    if (!outcome.limited) return reason("manualExpire", { time });
    this.deps.logger.warn("manual revert limit", { consumer: id, policy: "ignore" });
    return reason("manualRevertLimit", { time });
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
