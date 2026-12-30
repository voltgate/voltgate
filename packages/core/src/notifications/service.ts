// Benachrichtigungen je Gerät (→ ADR-040): Der Core hält die Regeln und entscheidet beim Senden
// eines Ereignisses, ein Addon stellt zu. „Nur einmal“ gilt als verbraucht, sobald ein Addon mit
// mindestens einem Kanal läuft. Jede Änderung meldet das WS-Thema `notifications`.
import { canSetNotification, type SwitchSession } from "@voltgate/sdk";
import { HttpError } from "@voltgate/sdk/internal";
import {
  NOTIFICATION_KINDS,
  type AssetNotifications,
  type NotificationDelivery,
  type NotificationKind,
  type NotificationMode,
  type NotificationRules,
  type RunSettings,
  type StoredNotifications,
} from "@voltgate/sdk/schema";
import type { HostListener } from "../addons/worker-host.js";
import type { AssetRecord, AssetRepo } from "../assets/asset-repo.js";
import type { StrategyService } from "../control/strategies.js";
import type { DeviceManager } from "../devices/device-manager.js";
import { DEFAULT_RUN_DELAY_MIN, DEFAULT_RUN_THRESHOLD_W } from "../events/run-monitor.js";
import { runSourceOf } from "../events/run-tracker.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import type { NotificationRuleRepo } from "./rule-repo.js";

/** WS-Thema: Regeln, Lauf oder Zustellung haben sich geändert (Nutzlast `{asset}`) */
export const NOTIFICATIONS_TOPIC = "notifications";

const DEFAULT_MODES: Record<NotificationKind, NotificationMode> = {
  started: "off",
  finished: "off",
  unreachable: "always",
  planMissed: "always",
};

/** Ereignisse mit einer Regel je Gerät */
const RULE_OF: Readonly<Record<string, NotificationKind>> = {
  "consumer.started": "started",
  "consumer.finished": "finished",
  "device.unreachable": "unreachable",
  "strategy-plan.plan.missed": "planMissed",
};

/** Ereignisse eines Geräts ohne Regel: nie eine Benachrichtigung */
const SILENT = new Set(["session.started", "session.ended"]);

export interface NotificationServiceDeps {
  rules: NotificationRuleRepo;
  assets: Pick<AssetRepo, "find">;
  devices: Pick<DeviceManager, "providesMap">;
  strategies: {
    repo: Pick<StrategyService["repo"], "list">;
    onChanged(listener: (node: string | null) => void): () => void;
  };
  host: { listen(listener: HostListener): () => void };
  events: Pick<EventHub, "register" | "publish">;
  logger: CoreLogger;
}

/** Sitzung bzw. Token der Anfrage mit Urheber fürs Log */
export interface NotificationAuth extends SwitchSession {
  actor: { by: string } | null;
}

export class NotificationService {
  /** Kanäle für Meldungen der Geräte je laufendem Addon (RPC `notifications.status`) */
  private readonly channels = new Map<string, number>();
  private runs: { isRunning(asset: string): boolean } | null = null;

  constructor(private readonly deps: NotificationServiceDeps) {
    deps.events.register(NOTIFICATIONS_TOPIC, () => ({ asset: null }));
    // Ein neu gestartetes Addon meldet seine Kanäle erneut
    deps.host.listen({
      status: (id, status) => status?.state !== "running" && this.setChannels(id, null),
    });
    // Ein Ladeplan blendet „Ladeplan verfehlt“ ein bzw. aus
    deps.strategies.onChanged((node) => this.publish(node));
  }

  /** Der `RunMonitor` entsteht erst mit den Ereignisquellen */
  setRuns(runs: { isRunning(asset: string): boolean }): void {
    this.runs = runs;
  }

  read(id: string): AssetNotifications {
    const asset = this.asset(id);
    const modes = this.modes(id);
    const source = this.runSource(asset);
    return {
      asset: id,
      rules: this.kindsOf(asset).map((kind) => ({ kind, mode: modes[kind] })),
      run: source === null ? null : { ...this.runSettings(id), source },
      running: this.runs?.isRunning(id) ?? false,
      delivery: this.delivery(),
    };
  }

  /** „Gestartet“ und „Fertig“ ändert jeder angemeldete Benutzer, alles andere nur Stufe `admin` */
  setMode(
    id: string,
    kind: NotificationKind,
    mode: NotificationMode,
    auth: NotificationAuth,
  ): AssetNotifications {
    const asset = this.asset(id);
    if (!canSetNotification(auth, kind))
      throw new HttpError(403, "forbidden", `Not allowed to change notification ${kind}`);
    if (!this.kindsOf(asset).includes(kind)) throw kindInvalid(id, kind);
    this.saveModes(id, { [kind]: mode });
    const by = auth.actor?.by;
    this.deps.logger.info("notification rule changed", { asset: id, kind, mode, by });
    this.publish(id);
    return this.read(id);
  }

  /** Wann das Gerät als fertig gilt; bei der Wallbox zählt nur die Wartezeit */
  setRun(id: string, settings: RunSettings, auth: NotificationAuth): AssetNotifications {
    const source = this.runSource(this.asset(id));
    if (source === null) throw kindInvalid(id, "finished");
    const { delay } = settings;
    const threshold = source === "power" ? settings.threshold : null;
    this.deps.rules.save({ ...this.stored(id), threshold, delay });
    const fields = { asset: id, threshold: threshold ?? undefined, delay, by: auth.actor?.by };
    this.deps.logger.info("consumer run settings changed", fields);
    this.publish(id);
    return this.read(id);
  }

  runSettings(id: string): RunSettings {
    const { threshold, delay } = this.stored(id);
    return {
      threshold: threshold ?? DEFAULT_RUN_THRESHOLD_W,
      delay: delay ?? DEFAULT_RUN_DELAY_MIN,
    };
  }

  /** Beginn oder Ende eines Laufs */
  runChanged(id: string): void {
    this.publish(id);
  }

  /**
   * Soll dieses Ereignis zugestellt werden? `undefined` für allgemeine Ereignisse ohne Regel je
   * Gerät. Danach steht „Nur einmal“ aller beteiligten Geräte auf „Aus“, sofern jemand zustellt.
   */
  decide(event: string, assets: readonly string[]): boolean | undefined {
    if (SILENT.has(event)) return false;
    const kind = Object.hasOwn(RULE_OF, event) ? RULE_OF[event] : undefined;
    if (!kind) return undefined;
    // Eine Verbindung ohne Gerät hat keine Regel, ihr Ausfall soll trotzdem auffallen
    if (assets.length === 0) return kind === "unreachable" ? true : undefined;
    const modes = assets.map((id) => ({ id, mode: this.modes(id)[kind] }));
    if (this.delivery() === "ready")
      for (const { id, mode } of modes) if (mode === "once") this.consume(id, kind);
    return modes.some(({ mode }) => mode !== "off");
  }

  delivery(): NotificationDelivery {
    if (this.channels.size === 0) return "missing";
    return [...this.channels.values()].some((count) => count > 0) ? "ready" : "no-channel";
  }

  /** Meldung eines Zustell-Addons; `null`, sobald es nicht mehr läuft */
  setChannels(addon: string, count: number | null): void {
    const before = this.delivery();
    if (count === null) this.channels.delete(addon);
    else this.channels.set(addon, count);
    if (this.delivery() !== before) this.publish(null);
  }

  private consume(id: string, kind: NotificationKind): void {
    this.saveModes(id, { [kind]: "off" });
    this.deps.logger.info("notification rule used", { asset: id, kind });
    this.publish(id);
  }

  private publish(asset: string | null): void {
    this.deps.events.publish(NOTIFICATIONS_TOPIC, { asset });
  }

  private asset(id: string): AssetRecord {
    const asset = this.deps.assets.find(id);
    if (!asset) throw new HttpError(404, "asset-not-found", `Device ${id} not found`, { id });
    return asset;
  }

  private kindsOf(asset: AssetRecord): NotificationKind[] {
    if (asset.function !== "consumer") return ["unreachable"];
    return NOTIFICATION_KINDS.filter((kind) => kind !== "planMissed" || this.hasPlan(asset.id));
  }

  private hasPlan(id: string): boolean {
    const targets = this.deps.strategies.repo.list();
    return targets.some((t) => t.addon === "strategy-plan" && t.node === id && t.enabled);
  }

  /** Nur Verbraucher mit Messung bzw. Wallbox haben eine Erkennung mit Wartezeit */
  private runSource(asset: AssetRecord): "power" | "charger" | null {
    if (asset.function !== "consumer") return null;
    const source = runSourceOf(this.deps.devices.providesMap().get(asset.device) ?? []);
    return source === "switch" ? null : source;
  }

  private modes(id: string): Record<NotificationKind, NotificationMode> {
    return { ...DEFAULT_MODES, ...this.stored(id).rules };
  }

  private saveModes(id: string, modes: NotificationRules): void {
    const stored = this.stored(id);
    this.deps.rules.save({ ...stored, rules: { ...stored.rules, ...modes } });
  }

  private stored(id: string): StoredNotifications {
    return this.deps.rules.find(id) ?? { asset: id, rules: {}, threshold: null, delay: null };
  }
}

function kindInvalid(id: string, kind: NotificationKind): HttpError {
  const message = `Device ${id} has no notification ${kind}`;
  return new HttpError(422, "notification-kind-invalid", message, { id, kind });
}
