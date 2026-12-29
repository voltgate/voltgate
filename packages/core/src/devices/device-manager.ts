// Geräteverwaltung: Instanzen anlegen, ändern, löschen; Worker konfigurieren; Status, Test, Befehle
import type { Clock } from "@voltgate/sdk";
import { errorMessage, HttpError, type Listeners, resolveSettings } from "@voltgate/sdk/internal";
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
  DeviceTestResult as DeviceTestResultSchema,
} from "@voltgate/sdk/schema";
import { Value } from "typebox/value";
import type { AddonManager } from "../addons/manager.js";
import type { InstalledAddon } from "../addons/store.js";
import { applySettingsInput, maskSettings, revealSettings } from "../addons/settings.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import type { SecretBox } from "../secrets/secret-box.js";
import type { CapabilityRegistry } from "./capability-registry.js";
import { commandFields, originFields, type CommandOrigin } from "./command-log.js";
import {
  IDLE_POWER_W,
  isIdleCharger,
  type CommandService,
  type ExternalChange,
} from "./commands.js";
import type { DatapointStore } from "./datapoints.js";
import type { DeviceRecord, DeviceStore } from "./device-store.js";
import {
  checkProvides,
  effectiveProvides,
  listDeviceTypes,
  providesViolation,
  resolveType,
  staleAfterMs,
  type ResolvedType,
} from "./device-types.js";
import { DeviceError } from "./errors.js";
import { normalizeMac } from "./discovery.js";
import { DeviceIdentities } from "./identity.js";
import { migrateReplacedTypes } from "./type-migration.js";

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

/** Geänderte Verbindung, geprüft, aber noch nicht gespeichert */
export interface PreparedUpdate {
  previous: DeviceRecord;
  next: DeviceRecord;
  /** Wirksame Capabilities vor und nach der Änderung */
  before: readonly string[];
  after: readonly string[];
  /** Kennung aus einem neuen Test bestätigt oder gelöscht: eine Abweichung ist aufgehoben */
  identityReset: boolean;
}

/** Prüfung vor einem Befehl; wirft, um ihn abzuweisen (z. B. ohne „Schalten erlauben“) */
export type CommandGuard = (device: string, capability: string) => void;

export class DeviceManager {
  private guard: CommandGuard = () => undefined;
  private readonly createdListeners: Listeners<string>;
  private readonly changedListeners: Listeners<string>;
  private readonly identities: DeviceIdentities;
  /** Fehlermeldung des letzten gescheiterten `configure` je Gerät */
  private readonly configureErrors = new Map<string, string>();

  constructor(private readonly opts: DeviceManagerOptions) {
    this.identities = new DeviceIdentities(opts);
    this.createdListeners = listenersOf(opts.logger, "device");
    this.changedListeners = listenersOf(opts.logger, "device");
    opts.addons.host.listen({
      ready: (addon) => void this.configureAll(addon),
      status: (addon, status) => opts.datapoints.setOffline(addon, status?.state !== "running"),
      event: (addon, event, payload) => this.workerEvent(addon, event, payload),
    });
    opts.addons.addRemoveCheck((addon) => this.assertNoDevices(addon));
    opts.addons.addInstallHook((addon) => this.migrateTypes(addon));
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
    for (const addon of this.opts.addons.store.list()) this.migrateOnStart(addon);
    for (const device of this.opts.store.list()) this.track(device);
    this.opts.datapoints.start();
  }

  stop(): void {
    this.opts.datapoints.stop();
  }

  /** Wie beim Installieren: ein Fehler bleibt im Log, der Start läuft weiter */
  private migrateOnStart(addon: InstalledAddon): void {
    try {
      this.migrateTypes(addon);
    } catch (err) {
      const fields = { addon: addon.manifest.id, error: errorMessage(err) };
      this.opts.logger.error("device type migration failed", fields);
    }
  }

  /** Verbindungen ersetzter Typen auf den neuen Typ umschreiben (`devices[].replaces`) */
  private migrateTypes(addon: InstalledAddon): void {
    const { store, logger } = this.opts;
    migrateReplacedTypes(store, addon.manifest.id, addon.manifest, logger);
  }

  types() {
    return listDeviceTypes(this.opts.addons.store);
  }

  list(): DeviceInfo[] {
    return this.opts.store.list().map((device) => this.toInfo(device));
  }

  /** Meldet die Verbindung eine andere Kennung als die gespeicherte (für die Begründung der Regelung) */
  isMismatched(id: string): boolean {
    return this.identities.isMismatched(id);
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
      if (resolved) map.set(device.id, effectiveProvides(device, resolved.def));
    }
    return map;
  }

  /** Prüfung vor jedem Befehl (API und Regelung) */
  setCommandGuard(guard: CommandGuard): void {
    this.guard = guard;
  }

  /** Nach dem Anlegen einer Verbindung */
  onCreated(listener: (device: string) => void): () => void {
    return this.createdListeners.add(listener);
  }

  /** Nach jeder gespeicherten Änderung einer Verbindung */
  onChanged(listener: (device: string) => void): () => void {
    return this.changedListeners.add(listener);
  }

  /** Inaktive Addons werden vorher aktiviert (Entscheidung 21) */
  async create(body: DeviceCreateBody): Promise<DeviceInfo> {
    const prepared = this.prepare(body);
    await this.ensureAddon(prepared);
    this.insert(prepared);
    await this.finishCreate(prepared);
    return this.toInfo(prepared.record);
  }

  /** Typ, Config und erkannte Capabilities prüfen, Kennung vergeben; speichert nichts */
  prepare(body: DeviceCreateBody): PreparedDevice {
    const resolved = resolveType(this.opts.addons.store, body.addon, body.type);
    this.opts.registry.assertKnown(resolved.def.provides);
    if (body.provides) checkProvides(resolved.def, body.provides);
    const config = applySettingsInput(resolved.schema, body.config, {}, this.opts.box);
    const record: DeviceRecord = {
      ...{ id: this.opts.store.uniqueId(body.name), addon: body.addon, type: body.type },
      ...{ name: body.name, config, enabled: body.enabled ?? true, created: this.opts.clock.now() },
      ...{ provides: body.provides ?? null, model: body.model ?? null },
      ...{ identity: body.identity ?? null, identityConfirmed: body.identity !== undefined },
    };
    return { record, provides: effectiveProvides(record, resolved.def) };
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
    this.opts.logger.info("device created", { ...fields, provides: prepared.provides.join(",") });
  }

  /** Nach dem Speichern: im Worker konfigurieren, Listener benachrichtigen */
  async finishCreate(prepared: PreparedDevice): Promise<void> {
    await this.configure(prepared.record);
    this.createdListeners.notify(prepared.record.id);
  }

  /**
   * Config, erkannte Capabilities, Modell und Kennung prüfen; speichert nichts. Geändert wird über
   * `AssetService.updateDevice`, das dazwischen die Geräte der Verbindung anpasst.
   */
  prepareUpdate(id: string, body: DeviceUpdateBody): PreparedUpdate {
    const previous = this.opts.store.get(id);
    const { schema, def } = this.resolve(previous);
    if (body.provides) checkProvides(def, body.provides);
    const config = body.config
      ? applySettingsInput(schema, body.config, previous.config, this.opts.box)
      : previous.config;
    const next: DeviceRecord = {
      ...{ ...previous, config, name: body.name ?? previous.name },
      ...{
        enabled: body.enabled ?? previous.enabled,
        provides: body.provides ?? previous.provides,
      },
      model: body.model ?? previous.model,
      ...identityUpdate(previous, body.identity, config),
    };
    const [before, after] = [effectiveProvides(previous, def), effectiveProvides(next, def)];
    const identityReset = body.identity !== undefined || next.identity !== previous.identity;
    return { previous, next, before, after, identityReset };
  }

  /**
   * Speichern, im Worker neu konfigurieren bzw. entfernen, Listener benachrichtigen. Nach dem neuen
   * Konfigurieren meldet der Worker die Kennung erneut; passt sie nicht, gilt die Sperre wieder.
   */
  async commitUpdate(prepared: PreparedUpdate): Promise<DeviceInfo> {
    const { previous, next, before, after } = prepared;
    if (next.enabled && !previous.enabled) await this.opts.addons.ensureRunning(next.addon);
    this.opts.store.update(next);
    if (prepared.identityReset) this.identities.clear(next.id);
    this.opts.commands.forget(next.id);
    if (next.enabled) await this.configure(next);
    else await this.unconfigure(next);
    const changed = before.join(",") !== after.join(",");
    const fields = { device: next.id, enabled: next.enabled };
    this.opts.logger.info(
      "device changed",
      changed ? { ...fields, provides: after.join(",") } : fields,
    );
    this.changedListeners.notify(next.id);
    return this.toInfo(next);
  }

  async remove(id: string): Promise<void> {
    const device = this.opts.store.get(id);
    await this.unconfigure(device);
    this.opts.commands.forget(id);
    this.identities.clear(id);
    this.configureErrors.delete(id);
    this.opts.store.delete(id);
    this.opts.logger.info("device removed", { device: id });
  }

  /**
   * Prüft die Config im Worker, ohne zu speichern; Fehler des Workers und Ergebnisse, die nicht
   * zum Typ passen, werden zum Ergebnis `ok: false`
   */
  async test(body: DeviceTestBody): Promise<DeviceTestResult> {
    const resolved = resolveType(this.opts.addons.store, body.addon, body.type);
    const stored = body.device ? this.opts.store.get(body.device).config : {};
    const sealed = applySettingsInput(resolved.schema, body.config, stored, this.opts.box);
    const config = revealSettings(resolved.schema, sealed, this.opts.box);
    await this.opts.addons.ensureRunning(body.addon);
    try {
      const params = { type: body.type, config, provides: resolved.def.provides };
      const { host } = this.opts.addons;
      const result = await host.call<unknown>(body.addon, "device.test", params, TEST_TIMEOUT_MS);
      return this.checkedResult(resolved, result);
    } catch (err) {
      return {
        ok: false,
        message: { key: "core.test.failed", params: { error: errorMessage(err) } },
      };
    }
  }

  /** Ergebnis des Workers gegen das Schema und die `provides` des Typs prüfen */
  private checkedResult(resolved: ResolvedType, result: unknown): DeviceTestResult {
    const fields = { addon: resolved.addon.manifest.id, type: resolved.def.type };
    if (!Value.Check(DeviceTestResultSchema, result)) {
      this.opts.logger.warn("device test result invalid", fields);
      return { ok: false, message: { key: "core.test.resultInvalid" } };
    }
    const capability = result.provides ? providesViolation(resolved.def, result.provides) : null;
    if (capability === null) return result;
    this.opts.logger.warn("device test result invalid", { ...fields, capability });
    const params = { capability: capability || "[]" };
    return { ok: false, message: { key: "core.test.providesInvalid", params } };
  }

  /**
   * Befehl an eine Verbindung mit Log (→ ADR-038): `debug "command sent"` beim Beginn, danach
   * `info "command confirmed"` bzw. `warn "command failed"`, auch bei Abweisung vor dem Senden.
   * Der Fehler geht danach unverändert an den Aufrufer.
   */
  async command(id: string, body: CommandBody, origin: CommandOrigin): Promise<CommandResult> {
    const { logger } = this.opts;
    const fields = { device: id, ...commandFields(body) };
    logger.debug("command sent", { ...fields, ...originFields(origin) });
    try {
      const result = await this.sendCommand(id, body);
      logger.info("command confirmed", { ...fields, ms: result.ms, ...originFields(origin) });
      return result;
    } catch (err) {
      const code = err instanceof HttpError ? err.code : undefined;
      const failure = { ...originFields(origin), code, error: errorMessage(err) };
      logger.warn("command failed", { ...fields, ...failure });
      throw err;
    }
  }

  /** Prüfungen (aktiv, Erlaubnis, Kennung, stromlos für Phasen), dann ausführen */
  private async sendCommand(id: string, body: CommandBody): Promise<CommandResult> {
    const device = this.opts.store.get(id);
    if (!device.enabled)
      throw new DeviceError("device-disabled", `Device ${id} is disabled`, { id });
    const { def } = this.resolve(device);
    this.guard(id, body.capability);
    this.identities.assertMatches(device);
    if (body.capability === "charger.phases@1" && body.name === "setPhases") this.assertIdle(id);
    const target = { id, addon: device.addon, provides: effectiveProvides(device, def) };
    return this.opts.commands.execute(target, body.capability, body.name, body.args);
  }

  /**
   * Phasen nur stromlos umschalten: Lädt die Wallbox, fließt noch Strom oder fehlt ein gültiger
   * Status, 409 `charger-busy`
   */
  private assertIdle(id: string): void {
    const { datapoints } = this.opts;
    const read = (device: string, capability: string) => datapoints.entries({ device, capability });
    if (isIdleCharger(read, id)) return;
    const { status } = datapoints.values(id, "charger@1");
    const { power } = datapoints.values(id, "meter.power@1");
    const flowing = typeof power === "number" && power >= IDLE_POWER_W;
    throw new DeviceError(
      "charger-busy",
      `Charger ${id} is busy, pause it before switching phases`,
      {
        id,
        ...{ status: typeof status === "string" ? status : null, power: flowing ? power : null },
      },
    );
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
    try {
      const config = revealSettings(resolved.schema, device.config, this.opts.box);
      const provides = effectiveProvides(device, resolved.def);
      const params = { id: device.id, type: device.type, config, provides };
      await this.opts.addons.host.call(device.addon, "device.configure", params);
      this.clearConfigureError(device);
    } catch (err) {
      const message = errorMessage(err);
      this.configureErrors.set(device.id, message);
      this.opts.logger.warn("device configure failed", { device: device.id, error: message });
      this.opts.datapoints.setStatus(device.addon, { device: device.id, state: "error", message });
    }
  }

  /** Nicht jedes Addon meldet `ok`: Den eigenen Fehler nimmt der Core zurück, andere bleiben */
  private clearConfigureError({ id, addon }: DeviceRecord): void {
    const message = this.configureErrors.get(id);
    this.configureErrors.delete(id);
    if (message === undefined || this.opts.datapoints.statusOf(id)?.message !== message) return;
    this.opts.datapoints.setStatus(addon, { device: id, state: "ok", message: null });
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
    // Secrets bleiben zu: Ein nicht lesbares hält weder den Start noch die Anmeldung auf
    const config = resolveSettings(resolved.schema, device.config);
    const tracked = {
      ...{ id: device.id, addon: device.addon, provides: effectiveProvides(device, resolved.def) },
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
    else if (event === "device.identity" && Value.Check(EVENTS["device.identity"].params, payload))
      this.reportIdentity(addon, payload.device, payload.identity);
    else this.opts.logger.warn("addon event invalid", { addon, event });
  }

  /** Nur für Geräte des meldenden Addons */
  private reportIdentity(addon: string, id: string, identity: string): void {
    const device = this.opts.store.find(id);
    if (device?.addon === addon) this.identities.report(device, identity);
    else this.opts.logger.warn("device identity of unknown device", { addon, device: id });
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
      provides: resolved ? effectiveProvides(device, resolved.def) : [],
      model: device.model,
      identity: this.identities.infoOf(device),
      status: resolved
        ? this.statusOf(device)
        : { state: "error", message: "core.device.typeMissing" },
    };
  }

  private statusOf(device: DeviceRecord): DeviceStatus {
    if (!device.enabled) return { state: "disabled", message: null };
    if (this.identities.isMismatched(device.id))
      return { state: "error", message: "core.device.identityMismatch" };
    if (!this.opts.addons.host.isRunning(device.addon)) {
      const error = this.opts.addons.host.status(device.addon)?.error ?? null;
      return { state: "offline", message: error };
    }
    return this.opts.datapoints.statusOf(device.id) ?? { state: "ok", message: null };
  }
}

/**
 * Kennung nach einer Änderung: aus dem neuen Test bestätigt; ändert sich die Config ohne Test, ist
 * die alte Kennung nicht mehr belegt und wird gelöscht; sonst bleibt sie
 */
function identityUpdate(
  previous: DeviceRecord,
  identity: string | undefined,
  config: DeviceRecord["config"],
): Pick<DeviceRecord, "identity" | "identityConfirmed"> {
  if (identity !== undefined) return { identity, identityConfirmed: true };
  if (JSON.stringify(config) !== JSON.stringify(previous.config))
    return { identity: null, identityConfirmed: false };
  return { identity: previous.identity, identityConfirmed: previous.identityConfirmed };
}
