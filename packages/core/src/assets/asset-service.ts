// Geräte (Assets): anlegen (auch mit neuer Verbindung, alles in einer Transaktion), ändern,
// „Schalten erlauben“, entfernen samt Bereinigung, Dienste für Verbindungen ohne Gerät und die
// Prüfung steuernder Befehle. Jede Änderung meldet `onChanged` (der Baum wird neu abgeleitet).
import { grantable } from "@voltgate/sdk";
import {
  assetCapability,
  capabilityLoss,
  controlOwner,
  functionFits,
  hasSwitchOption,
  HttpError,
  type Listeners,
  storedSwitchable,
  type AssetFn,
} from "@voltgate/sdk/internal";
import type {
  Asset,
  AssetBody,
  AssetsCreateBody,
  AssetUpdateBody,
  DeviceInfo,
  DeviceUpdateBody,
  OutlookSwitching,
} from "@voltgate/sdk/schema";
import { transaction, type Database } from "../db/database.js";
import type { DeviceManager, PreparedDevice } from "../devices/device-manager.js";
import { DeviceError } from "../devices/errors.js";
import type { HouseRepo } from "../house/house-repo.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";
import { checkAsset, storedSettings, type AssetCheck } from "./asset-check.js";
import { AssetRepo, type AssetRecord } from "./asset-repo.js";
import { forgetNodes } from "./forget.js";
import { removeFromHoldLists } from "./hold-lists.js";
import { nextNodeSort, uniqueNodeId } from "./node-ids.js";

/** Regelung: Modus „Aus“ und Handschaltung beenden, ohne einen Befehl zu senden */
export interface SwitchingControl {
  disableSwitching(id: string): void;
}

export interface AssetServiceOptions {
  db: Database;
  house: HouseRepo;
  devices: DeviceManager;
  clock: { now(): number };
  logger: CoreLogger;
}

export class AssetService {
  readonly repo: AssetRepo;
  private control: SwitchingControl | null = null;
  private readonly listeners: Listeners;

  constructor(private readonly opts: AssetServiceOptions) {
    this.repo = new AssetRepo(opts.db);
    this.listeners = listenersOf(opts.logger, "asset");
    opts.devices.setCommandGuard((device, capability) => this.guardCommand(device, capability));
    opts.devices.onCreated(() => this.ensureServiceAssets());
  }

  /** Regelung (entsteht nach diesem Dienst) */
  setControl(control: SwitchingControl): void {
    this.control = control;
  }

  onChanged(listener: () => void): () => void {
    return this.listeners.add(listener);
  }

  list(): Asset[] {
    const provides = this.opts.devices.providesMap();
    return this.repo.list().map((asset) => toAsset(asset, provides.get(asset.device)));
  }

  get(id: string): Asset {
    const asset = this.record(id);
    return toAsset(asset, this.opts.devices.providesMap().get(asset.device));
  }

  /** Legt Geräte an einer vorhandenen oder neuen Verbindung an; nichts entsteht bei einem Fehler */
  async create(body: AssetsCreateBody): Promise<Asset[]> {
    const target = this.connection(body.device);
    this.checkNew(body.assets, target.provides, target.existing);
    if (target.prepared) await this.opts.devices.ensureAddon(target.prepared);
    const ids = transaction(this.opts.db, () => {
      if (target.prepared) this.opts.devices.insert(target.prepared);
      return body.assets.map((asset) => this.insert(target.id, asset, target.provides));
    });
    if (target.prepared) await this.opts.devices.finishCreate(target.prepared);
    this.listeners.notify();
    return ids.map((id) => this.get(id));
  }

  update(id: string, body: AssetUpdateBody): Asset {
    const asset = this.record(id);
    const fn = body.function;
    checkAsset(body, { ...this.checkOf(asset.device, id), previous: asset.function });
    if (fn !== "measurement" && this.opts.house.circuits().some((c) => c.meter === id))
      throw new HttpError(422, "meter-invalid", `${id} is the meter of a circuit`, { meter: id });
    // Ein Wechsel der Funktion setzt die Erlaubnis zurück (Speicher immer erlaubt)
    const wanted = asset.switchable && fn === asset.function;
    const switchable = storedSwitchable(fn, wanted, this.providesOf(asset.device));
    const next = { ...asset, ...normalized(body), switchable };
    transaction(this.opts.db, () => {
      this.repo.update(next);
      // Kein Verbraucher mehr: aus „Halten, solange läuft“ aller Speicher nehmen
      if (asset.function === "consumer" && fn !== "consumer") removeFromHoldLists(this.repo, [id]);
    });
    this.listeners.notify();
    this.opts.logger.info("asset changed", { asset: id });
    return this.get(id);
  }

  /** Erlaubnis eines Verbrauchers mit Schalter bzw. Wallbox ändern; Aus setzt den Modus „Aus“ ohne Befehl */
  setSwitchable(id: string, switchable: boolean): Asset {
    const asset = this.record(id);
    if (!hasSwitchOption(asset.function, this.providesOf(asset.device) ?? []))
      throw new HttpError(422, "function-invalid", `Switching ${id} cannot be changed`, { id });
    this.repo.update({ ...asset, switchable });
    this.listeners.notify();
    if (!switchable) {
      this.control?.disableSwitching(id);
      this.opts.logger.info("switching disabled", { asset: id });
    } else this.opts.logger.info("switching allowed", { asset: id });
    return this.get(id);
  }

  /**
   * Vor dem Speichern neuer Capabilities einer Verbindung: passt eine Funktion nicht mehr, 409
   * `capability-missing` ohne Änderung; sonst verlieren Verbraucher ohne ihre Schalt-Capability die
   * Erlaubnis (wie `setSwitchable(false)`, solange die alten Capabilities gelten). Liefert sie.
   */
  applyProvides(device: string, before: readonly string[], after: readonly string[]): string[] {
    const loss = capabilityLoss(this.repo.byDevice(device), before, after);
    if (loss.invalid.length > 0) {
      const message = `${loss.invalid.join(", ")} no longer fit ${device}`;
      throw new DeviceError("capability-missing", message, { assets: loss.invalid.join(", ") });
    }
    for (const id of loss.revoke) {
      this.setSwitchable(id, false);
      this.opts.logger.warn("switching revoked", { asset: id, reason: "capability-lost" });
    }
    return loss.revoke;
  }

  /**
   * Ändert eine Verbindung: erst alles prüfen (422), dann die Funktionen der Geräte (409), dann bei
   * verlorenem Schalten die Erlaubnis entziehen, zuletzt speichern; scheitert das Speichern, bleibt
   * der sichere Zustand
   */
  async updateDevice(device: string, body: DeviceUpdateBody): Promise<DeviceInfo> {
    const prepared = this.opts.devices.prepareUpdate(device, body);
    if (body.provides) this.applyProvides(device, prepared.before, prepared.after);
    return this.opts.devices.commitUpdate(prepared);
  }

  /** Entfernt das Gerät; mit dem letzten Gerät auch die Verbindung */
  async remove(id: string): Promise<void> {
    const asset = this.record(id);
    const last = this.repo.byDevice(asset.device).length === 1;
    this.deleteAssets([asset]);
    if (last) await this.opts.devices.remove(asset.device);
    this.listeners.notify();
    this.opts.logger.info("asset removed", {
      asset: id,
      device: asset.device,
      removedDevice: last,
    });
  }

  /** Entfernt eine Verbindung samt ihrer Geräte */
  async removeDevice(device: string): Promise<void> {
    this.opts.devices.info(device);
    this.deleteAssets(this.repo.byDevice(device));
    await this.opts.devices.remove(device);
    this.listeners.notify();
  }

  /** Verbindungen ohne Gerät mit nur anlagenweiten Capabilities (Tarif, Prognose, notify) */
  ensureServiceAssets(): void {
    const provides = this.opts.devices.providesMap();
    const used = new Set(this.repo.list().map((asset) => asset.device));
    const missing = this.opts.devices.list().filter((device) => {
      const caps = provides.get(device.id);
      return !used.has(device.id) && caps !== undefined && functionFits("service", caps);
    });
    for (const device of missing) {
      const id = this.insert(device.id, { function: "service", name: device.name }, []);
      this.opts.logger.info("service asset created", { asset: id, device: device.id });
    }
    if (missing.length > 0) this.listeners.notify();
  }

  /** Steuernde Befehle nur mit „Schalten erlauben“ am zuständigen Gerät der Verbindung */
  guardCommand(device: string, capability: string): void {
    const owner = controlOwner(capability);
    if (!owner) return;
    // Speicher dürfen immer schalten, Verbraucher nur mit Erlaubnis
    const allowed = this.repo
      .byDevice(device)
      .some((a) => a.function === owner && (owner === "storage" || a.switchable));
    if (allowed) return;
    throw new HttpError(409, "switching-not-allowed", `Switching ${device} is not allowed`, {
      device,
      capability,
    });
  }

  /** Geräte der Verbindung, denen die steuernde Capability gehört (leer bei nicht steuernden) */
  ownersOf(device: string, capability: string): string[] {
    const owner = controlOwner(capability);
    if (!owner) return [];
    return this.repo
      .byDevice(device)
      .filter((asset) => asset.function === owner)
      .map((asset) => asset.id);
  }

  /** Lässt sich das Gerät einem User freigeben? Unbekannte Geräte nicht */
  isGrantable(id: string): boolean {
    const asset = this.repo.find(id);
    if (!asset) return false;
    return grantable(asset.function, this.providesOf(asset.device) ?? []);
  }

  /**
   * Darf voltgate das Gerät schalten? Verbraucher mit Schalter bzw. Wallbox nach „Schalten
   * erlauben“, Speicher mit `battery.control@1`; sonst und ohne bekannte Capabilities `unsupported`
   */
  switching(id: string): OutlookSwitching {
    const asset = this.record(id);
    const provides = this.providesOf(asset.device);
    if (provides === undefined) return "unsupported";
    if (asset.function === "storage")
      return provides.includes("battery.control@1") ? "allowed" : "unsupported";
    if (!hasSwitchOption(asset.function, provides)) return "unsupported";
    return asset.switchable ? "allowed" : "not-allowed";
  }

  private providesOf(device: string): readonly string[] | undefined {
    return this.opts.devices.providesMap().get(device);
  }

  private record(id: string): AssetRecord {
    const asset = this.repo.find(id);
    if (!asset) throw new HttpError(404, "asset-not-found", `Device ${id} not found`, { id });
    return asset;
  }

  /** Vorhandene Verbindung oder eine vorbereitete neue */
  private connection(device: AssetsCreateBody["device"]) {
    if ("id" in device) {
      this.opts.devices.info(device.id);
      const provides = this.opts.devices.providesMap().get(device.id);
      if (!provides)
        throw new HttpError(422, "function-invalid", `Type of ${device.id} unknown`, {});
      return { id: device.id, provides, existing: this.repo.byDevice(device.id), prepared: null };
    }
    const prepared: PreparedDevice = this.opts.devices.prepare(device);
    return { id: prepared.record.id, provides: prepared.provides, existing: [], prepared };
  }

  /** Alle Blöcke prüfen, bevor etwas entsteht; jeder belegt für die folgenden */
  private checkNew(
    bodies: readonly AssetBody[],
    provides: readonly string[],
    existing: readonly AssetRecord[],
  ): void {
    const base = this.checkOf(null, null);
    const others: { function: AssetFn }[] = [...existing];
    let hasGrid = base.hasGrid;
    for (const body of bodies) {
      checkAsset(body, { ...base, provides, others, hasGrid });
      others.push({ function: body.function });
      hasGrid ||= body.function === "grid";
    }
  }

  private checkOf(device: string | null, self: string | null): AssetCheck {
    const all = this.repo.list().filter((asset) => asset.id !== self);
    return {
      provides: device === null ? undefined : this.opts.devices.providesMap().get(device),
      others: all.filter((asset) => asset.device === device),
      hasGrid: all.some((asset) => asset.function === "grid"),
      rooms: new Set(this.opts.house.rooms().map((room) => room.id)),
      circuits: new Set(this.opts.house.circuits().map((circuit) => circuit.id)),
      consumers: new Set(all.filter((a) => a.function === "consumer").map((asset) => asset.id)),
    };
  }

  private insert(device: string, body: AssetBody, provides: readonly string[]): string {
    const nodes = { assets: this.repo, house: this.opts.house };
    const id = uniqueNodeId(nodes, body.name);
    const switchable = storedSwitchable(body.function, body.switchable === true, provides);
    const record = { ...normalized(body), id, device, switchable, sort: nextNodeSort(nodes) };
    this.repo.insert({ ...record, created: this.opts.clock.now() });
    return id;
  }

  /** Zähler-Verweise lösen, Geräte löschen, Regelung und Strategien bereinigen */
  private deleteAssets(assets: readonly AssetRecord[]): void {
    const ids = assets.map((asset) => asset.id);
    transaction(this.opts.db, () => {
      for (const id of ids) this.opts.house.clearMeter(id);
      for (const id of ids) this.repo.delete(id);
      forgetNodes(this.opts.db, ids);
    });
  }
}

/** Felder mit Defaults; Netz und Dienste hängen an keinem Kreis */
function normalized(body: AssetUpdateBody) {
  const inTree = body.function !== "grid" && body.function !== "service";
  return {
    ...{ function: body.function, name: body.name, icon: body.icon ?? null },
    ...{ room: body.room ?? null, circuit: inTree ? (body.circuit ?? null) : null },
    settings: storedSettings(body.function, body.settings),
  };
}

function toAsset(asset: AssetRecord, provides: readonly string[] | undefined): Asset {
  return { ...asset, capability: assetCapability(asset.function, asset.switchable, provides) };
}
