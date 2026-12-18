// Geräteverwaltung: Instanzen anlegen, ändern, löschen; Worker konfigurieren; Status, Test, Befehle
import type { Clock } from "@voltgate/sdk";
import { errorMessage } from "@voltgate/sdk/internal";
import {
  RPC_METHODS,
  type CommandBody,
  type CommandResult,
  type DeviceConfig,
  type DeviceCreateBody,
  type DeviceDetail,
  type DeviceInfo,
  type DeviceStatus,
  type DeviceTestBody,
  type DeviceTestResult,
  type DeviceUpdateBody,
} from "@voltgate/sdk/schema";
import { Value } from "typebox/value";
import type { AddonManager } from "../addons/manager.js";
import { applySettingsInput, maskSettings, revealSettings } from "../addons/settings.js";
import type { CoreLogger } from "../logger.js";
import type { SecretBox } from "../secrets/secret-box.js";
import type { CapabilityRegistry } from "./capability-registry.js";
import type { CommandService, ExternalChange } from "./commands.js";
import type { DatapointStore } from "./datapoints.js";
import type { DeviceRecord, DeviceStore } from "./device-store.js";
import { listDeviceTypes, resolveType, staleAfterMs, type ResolvedType } from "./device-types.js";
import { DeviceError } from "./errors.js";
import { normalizeMac } from "./discovery.js";

/** Wartezeit auf das Ergebnis von „Verbindung testen“ */
const TEST_TIMEOUT_MS = 15_000;

const EVENTS = RPC_METHODS.coreEvents;

export interface DeviceManagerOptions {
  store: DeviceStore;
  addons: AddonManager;
  box: SecretBox;
  registry: CapabilityRegistry;
  datapoints: DatapointStore;
  commands: CommandService;
  clock: Clock;
  logger: CoreLogger;
}

/** Neue Verbindung, geprüft, aber noch nicht gespeichert */
export interface PreparedDevice {
  record: DeviceRecord;
  provides: readonly string[];
}

/** Prüfung vor einem Befehl; wirft, um ihn abzuweisen (z. B. ohne „Schalten erlauben“) */
export type CommandGuard = (device: string, capability: string) => void;

export class DeviceManager {
  private guard: CommandGuard = () => undefined;
  private readonly createdListeners = new Set<(device: string) => void>();

  constructor(private readonly opts: DeviceManagerOptions) {
    opts.addons.host.listen({
      ready: (addon) => void this.configureAll(addon),
      status: (addon, status) => opts.datapoints.setOffline(addon, status?.state !== "running"),
      event: (addon, event, payload) => this.workerEvent(addon, event, payload),
    });
    opts.addons.addRemoveCheck((addon) => this.assertNoDevices(addon));
  }

  get datapoints(): DatapointStore {
    return this.opts.datapoints;
  }

  /** Zustandswechsel ohne Befehl, z. B. eine Handschaltung am Gerät */
  onExternalChange(listener: (change: ExternalChange) => void): () => void {
    return this.opts.commands.onExternalChange(listener);
  }

  get registry(): CapabilityRegistry {
    return this.opts.registry;
  }

  /** Aktive Geräte anmelden (Werte erst nach `ready` des Addons), Alterung starten */
  start(): void {
    for (const device of this.opts.store.list()) this.track(device);
    this.opts.datapoints.start();
  }

  stop(): void {
    this.opts.datapoints.stop();
  }

  types() {
    return listDeviceTypes(this.opts.addons.store);
  }

  list(): DeviceInfo[] {
    return this.opts.store.list().map((device) => this.toInfo(device));
  }

  info(id: string): DeviceInfo {
    return this.toInfo(this.opts.store.get(id));
  }

  detail(id: string): DeviceDetail {
    const device = this.info(id);
    return { device, datapoints: this.opts.datapoints.entries({ device: id }) };
  }

  /** Adressen (`host`, `mac`) der angelegten Geräte, kleingeschrieben, für die Discovery */
  knownAddresses(): Set<string> {
    const addresses = new Set<string>();
    for (const { config } of this.opts.store.list()) {
      if (typeof config.host === "string") addresses.add(config.host.trim().toLowerCase());
      if (typeof config.mac === "string") addresses.add(normalizeMac(config.mac));
    }
    return addresses;
  }

  config(id: string): DeviceConfig {
    const device = this.opts.store.get(id);
    const { schema } = this.resolve(device);
    return { schema, values: maskSettings(schema, device.config) };
  }

  /** Capabilities je Verbindung; Verbindungen ohne bekannten Typ fehlen */
  providesMap(): Map<string, readonly string[]> {
    const map = new Map<string, readonly string[]>();
    for (const device of this.opts.store.list()) {
      const resolved = this.tryResolve(device);
      if (resolved) map.set(device.id, resolved.def.provides);
    }
    return map;
  }

  /** Prüfung vor jedem Befehl (API und Regelung) */
  setCommandGuard(guard: CommandGuard): void {
    this.guard = guard;
  }

  /** Nach dem Anlegen einer Verbindung */
  onCreated(listener: (device: string) => void): () => void {
    this.createdListeners.add(listener);
    return () => this.createdListeners.delete(listener);
  }

  /** Inaktive Addons werden vorher aktiviert (Entscheidung 21) */
  async create(body: DeviceCreateBody): Promise<DeviceInfo> {
    const prepared = this.prepare(body);
    await this.ensureAddon(prepared);
    this.insert(prepared);
    await this.finishCreate(prepared);
    return this.toInfo(prepared.record);
  }

  /** Typ und Config prüfen, Kennung vergeben; speichert nichts */
  prepare(body: DeviceCreateBody): PreparedDevice {
    const resolved = resolveType(this.opts.addons.store, body.addon, body.type);
    this.opts.registry.assertKnown(resolved.def.provides);
    const config = applySettingsInput(resolved.schema, body.config, {}, this.opts.box);
    const record: DeviceRecord = {
      ...{ id: this.opts.store.uniqueId(body.name), addon: body.addon, type: body.type },
      ...{ name: body.name, config, enabled: body.enabled ?? true, created: this.opts.clock.now() },
    };
    return { record, provides: resolved.def.provides };
  }

  /** Addon einer aktiven neuen Verbindung starten (vor dem Speichern) */
  async ensureAddon(prepared: PreparedDevice): Promise<void> {
    if (prepared.record.enabled) await this.opts.addons.ensureRunning(prepared.record.addon);
  }

  /** Speichert synchron (auch innerhalb einer Transaktion) */
  insert(prepared: PreparedDevice): void {
    const { record } = prepared;
    this.opts.store.insert(record);
    const fields = { device: record.id, addon: record.addon, type: record.type };
    this.opts.logger.info("device created", fields);
  }

  /** Nach dem Speichern: im Worker konfigurieren, Listener benachrichtigen */
  async finishCreate(prepared: PreparedDevice): Promise<void> {
    await this.configure(prepared.record);
    for (const listener of this.createdListeners) listener(prepared.record.id);
  }

  async update(id: string, body: DeviceUpdateBody): Promise<DeviceInfo> {
    const device = this.opts.store.get(id);
    const { schema } = this.resolve(device);
    const config = body.config
      ? applySettingsInput(schema, body.config, device.config, this.opts.box)
      : device.config;
    const next = {
      ...device,
      config,
      name: body.name ?? device.name,
      enabled: body.enabled ?? device.enabled,
    };
    if (next.enabled && !device.enabled) await this.opts.addons.ensureRunning(device.addon);
    this.opts.store.update(next);
    this.opts.commands.forget(id);
    if (next.enabled) await this.configure(next);
    else await this.unconfigure(next);
    this.opts.logger.info("device changed", { device: id, enabled: next.enabled });
    return this.toInfo(next);
  }

  async remove(id: string): Promise<void> {
    const device = this.opts.store.get(id);
    await this.unconfigure(device);
    this.opts.commands.forget(id);
    this.opts.store.delete(id);
    this.opts.logger.info("device removed", { device: id });
  }

  /** Prüft die Config im Worker, ohne zu speichern; Fehler des Workers werden zum Ergebnis */
  async test(body: DeviceTestBody): Promise<DeviceTestResult> {
    const resolved = resolveType(this.opts.addons.store, body.addon, body.type);
    const stored = body.device ? this.opts.store.get(body.device).config : {};
    const sealed = applySettingsInput(resolved.schema, body.config, stored, this.opts.box);
    const config = revealSettings(resolved.schema, sealed, this.opts.box);
    await this.opts.addons.ensureRunning(body.addon);
    try {
      const params = { type: body.type, config };
      return await this.opts.addons.host.call(body.addon, "device.test", params, TEST_TIMEOUT_MS);
    } catch (err) {
      return {
        ok: false,
        message: { key: "core.test.failed", params: { error: errorMessage(err) } },
      };
    }
  }

  async command(id: string, body: CommandBody): Promise<CommandResult> {
    const device = this.opts.store.get(id);
    if (!device.enabled)
      throw new DeviceError("device-disabled", `Device ${id} is disabled`, { id });
    const { def } = this.resolve(device);
    this.guard(id, body.capability);
    const target = { id, addon: device.addon, provides: def.provides };
    return this.opts.commands.execute(target, body.capability, body.name, body.args);
  }

  /**
   * Nach jedem `ready` (auch nach einem Neustart) alle aktiven Geräte des Addons neu konfigurieren.
   * Der bekannte Zustand der Befehle gilt nicht mehr: Die erste Meldung ist keine Handschaltung.
   */
  private async configureAll(addon: string): Promise<void> {
    for (const device of this.opts.store.list()) {
      if (device.addon !== addon) continue;
      this.opts.commands.forget(device.id);
      await this.configure(device);
    }
  }

  /** Meldet das Gerät an und übergibt die Config; Fehler stehen danach im Status des Geräts */
  private async configure(device: DeviceRecord): Promise<void> {
    const resolved = this.track(device);
    if (!resolved || !device.enabled || !this.opts.addons.host.isRunning(device.addon)) return;
    const config = revealSettings(resolved.schema, device.config, this.opts.box);
    try {
      const params = { id: device.id, type: device.type, config };
      await this.opts.addons.host.call(device.addon, "device.configure", params);
    } catch (err) {
      const message = errorMessage(err);
      this.opts.logger.warn("device configure failed", { device: device.id, error: message });
      this.opts.datapoints.setStatus(device.addon, { device: device.id, state: "error", message });
    }
  }

  private async unconfigure(device: DeviceRecord): Promise<void> {
    this.opts.datapoints.untrack(device.id);
    if (!this.opts.addons.host.isRunning(device.addon)) return;
    try {
      await this.opts.addons.host.call(device.addon, "device.remove", { id: device.id });
    } catch (err) {
      this.opts.logger.warn("device remove failed", {
        device: device.id,
        error: errorMessage(err),
      });
    }
  }

  /** Aktive Geräte mit bekanntem Typ in den Datenpunkten anmelden */
  private track(device: DeviceRecord): ResolvedType | null {
    const resolved = this.tryResolve(device);
    if (!device.enabled || !resolved) {
      this.opts.datapoints.untrack(device.id);
      return resolved;
    }
    const config = revealSettings(resolved.schema, device.config, this.opts.box);
    const tracked = {
      ...{ id: device.id, addon: device.addon, provides: resolved.def.provides },
      staleAfterMs: staleAfterMs(resolved.def, config),
    };
    this.opts.datapoints.track(tracked, !this.opts.addons.host.isRunning(device.addon));
    return resolved;
  }

  private workerEvent(addon: string, event: string, payload: unknown): void {
    if (event === "datapoints.publish" && Value.Check(EVENTS["datapoints.publish"].params, payload))
      this.opts.datapoints.publish(addon, payload);
    else if (event === "device.status" && Value.Check(EVENTS["device.status"].params, payload))
      this.opts.datapoints.setStatus(addon, payload);
    else this.opts.logger.warn("addon event invalid", { addon, event });
  }

  private assertNoDevices(addon: string): void {
    const devices = this.opts.store.list().filter((device) => device.addon === addon);
    if (devices.length === 0) return;
    const ids = devices.map((device) => device.id);
    throw new DeviceError("addon-has-devices", `${addon} still has devices: ${ids.join(", ")}`, {
      addon,
      devices: ids,
    });
  }

  private resolve(device: DeviceRecord): ResolvedType {
    return resolveType(this.opts.addons.store, device.addon, device.type);
  }

  private tryResolve(device: DeviceRecord): ResolvedType | null {
    try {
      return this.resolve(device);
    } catch {
      // Typ fehlt nach einem Update des Addons: Das Gerät bleibt, der Status zeigt den Fehler
      return null;
    }
  }

  private toInfo(device: DeviceRecord): DeviceInfo {
    const resolved = this.tryResolve(device);
    return {
      ...{ id: device.id, addon: device.addon, type: device.type, name: device.name },
      ...{ enabled: device.enabled, created: device.created },
      provides: resolved?.def.provides ?? [],
      status: resolved
        ? this.statusOf(device)
        : { state: "error", message: "core.device.typeMissing" },
    };
  }

  private statusOf(device: DeviceRecord): DeviceStatus {
    if (!device.enabled) return { state: "disabled", message: null };
    if (!this.opts.addons.host.isRunning(device.addon)) {
      const error = this.opts.addons.host.status(device.addon)?.error ?? null;
      return { state: "offline", message: error };
    }
    return this.opts.datapoints.statusOf(device.id) ?? { state: "ok", message: null };
  }
}
