// Addon-Verwaltung für API und Start: Installation, Aktivierung, Settings, Entfernen, Status
import type {
  AddonInfo,
  AddonManifest,
  AddonSettings,
  AddonStatus,
  AddonStatusEntry,
} from "@voltgate/sdk/schema";
import {
  errorMessage,
  isRequiredAddon,
  REQUIRED_ADDONS,
  RETIRED_ADDONS,
} from "@voltgate/sdk/internal";
import type { AddonUpdate } from "../catalog/status.js";
import type { CoreLogger } from "../logger.js";
import type { SecretBox } from "../secrets/secret-box.js";
import type { EventHub } from "../server/events.js";
import { assertDependenciesActive, assertEngine, assertNotInUse } from "./dependencies.js";
import { AddonError } from "./errors.js";
import type { AddonI18n } from "./i18n-registry.js";
import type { AddonPackage } from "./package.js";
import { applySettingsInput, maskSettings, schemaOf } from "./settings.js";
import type { AddonStore, InstalledAddon, InstallOptions } from "./store.js";
import { hasRuntime, type AddonHost } from "./worker-host.js";

export const ADDONS_TOPIC = "addons";

export interface AddonManagerParts {
  store: AddonStore;
  host: AddonHost;
  i18n: AddonI18n;
  box: SecretBox;
  events: EventHub;
  logger: CoreLogger;
}

export class AddonManager {
  private readonly removeChecks: ((id: string) => void)[] = [];
  private readonly installHooks: ((addon: InstalledAddon) => void)[] = [];
  private readonly changeListeners: (() => void)[] = [];
  private updateLookup: (addon: InstalledAddon) => AddonUpdate | null = () => null;

  constructor(private readonly parts: AddonManagerParts) {}

  /** Prüfung vor dem Löschen (z. B. „hat noch Geräte“); wirft, um das Löschen zu verhindern */
  addRemoveCheck(check: (id: string) => void): void {
    this.removeChecks.push(check);
  }

  /** Nach dem Speichern einer Installation, bevor der Worker startet (z. B. Typ-Migration) */
  addInstallHook(hook: (addon: InstalledAddon) => void): void {
    this.installHooks.push(hook);
  }

  /** Nach jeder Änderung (Installation, Aktivierung, Entfernen, Statuswechsel) */
  onChanged(listener: () => void): void {
    this.changeListeners.push(listener);
  }

  /** Liefert Version und Hinweise eines verfügbaren Updates (Marketplace, aus dem Cache der Kataloge) */
  setUpdateLookup(lookup: (addon: InstalledAddon) => AddonUpdate | null): void {
    this.updateLookup = lookup;
  }

  /** Aktiviert ein inaktives Addon (ohne Bestätigung) und wartet, bis es läuft */
  async ensureRunning(id: string): Promise<void> {
    if (!this.parts.store.get(id).enabled) await this.setEnabled(id, true);
    await this.parts.host.whenRunning(id);
  }

  get store(): AddonStore {
    return this.parts.store;
  }

  get host(): AddonHost {
    return this.parts.host;
  }

  /** Lädt die Texte aller Addons, aktiviert Pflicht-Addons und startet die aktiven */
  async start(): Promise<void> {
    this.enableRequired();
    for (const addon of this.parts.store.list()) await this.parts.i18n.load(addon);
    await this.parts.host.startAll();
  }

  /** Entfallene Addons: mitgelieferte entfernen, andere deaktivieren; Fehler nur ins Log */
  async retire(): Promise<void> {
    for (const id of RETIRED_ADDONS) {
      const addon = this.parts.store.find(id);
      if (!addon) continue;
      try {
        await this.retireOne(id, addon.source, addon.enabled);
      } catch (err) {
        this.parts.logger.warn("retired addon kept", { addon: id, error: errorMessage(err) });
      }
    }
  }

  private async retireOne(id: string, source: string, enabled: boolean): Promise<void> {
    if (source === "bundled") {
      await this.remove(id);
      this.parts.logger.info("retired addon removed", { addon: id });
    } else if (enabled) {
      await this.setEnabled(id, false);
      this.parts.logger.warn("retired addon disabled", { addon: id, source });
    }
  }

  /** Eine ältere Installation kann Übersicht oder Verlauf deaktiviert haben */
  private enableRequired(): void {
    for (const id of REQUIRED_ADDONS) {
      if (this.parts.store.find(id)?.enabled !== false) continue;
      this.parts.store.setEnabled(id, true);
      this.parts.logger.warn("required addon enabled", { addon: id });
    }
  }

  stop(): Promise<void> {
    return this.parts.host.stopAll();
  }

  list(): AddonInfo[] {
    return this.parts.store.list().map((addon) => this.toInfo(addon));
  }

  info(id: string): AddonInfo {
    return this.toInfo(this.parts.store.get(id));
  }

  async install(pkg: AddonPackage, options: InstallOptions) {
    assertEngine(pkg.manifest);
    const { addon, previousVersion } = await this.parts.store.install(pkg, options);
    this.runInstallHooks(addon);
    await this.changed(addon);
    const { id, version } = addon.manifest;
    this.parts.logger.info("addon installed", {
      addon: id,
      version,
      previous: previousVersion,
      source: options.source,
    });
    return { addon: this.toInfo(addon), previousVersion };
  }

  /** Aktivieren prüft API, Abhängigkeiten und Bestätigung; Deaktivieren prüft abhängige Addons */
  async setEnabled(id: string, enabled: boolean, confirm = false): Promise<AddonInfo> {
    const addon = this.parts.store.get(id);
    if (enabled) this.assertCanEnable(addon, confirm);
    else this.assertCanDisable(id);
    const updated = this.parts.store.setEnabled(id, enabled);
    await this.changed(updated);
    this.parts.logger.info(enabled ? "addon enabled" : "addon disabled", { addon: id });
    return this.toInfo(updated);
  }

  settings(id: string): AddonSettings {
    const addon = this.parts.store.get(id);
    const schema = schemaOf(addon.manifest.settings);
    return { schema, values: maskSettings(schema, addon.settings) };
  }

  /** Speichert eine Teilmenge; das laufende Addon erhält `settings.changed` */
  updateSettings(id: string, input: unknown): AddonSettings {
    const addon = this.parts.store.get(id);
    const schema = schemaOf(addon.manifest.settings);
    const values = applySettingsInput(schema, input, addon.settings, this.parts.box);
    const updated = this.parts.store.setSettings(id, values);
    this.parts.host.settingsChanged(updated);
    this.parts.logger.info("addon settings changed", {
      addon: id,
      keys: Object.keys(values).join(","),
    });
    return { schema, values: maskSettings(schema, updated.settings) };
  }

  async remove(id: string): Promise<void> {
    this.parts.store.get(id);
    this.assertCanDisable(id);
    this.removeChecks.forEach((check) => check(id));
    await this.parts.host.stop(id);
    await this.parts.store.remove(id);
    this.parts.i18n.unload(id);
    this.publish();
    this.parts.logger.info("addon removed", { addon: id });
  }

  /** Statuseinträge für das WS-Thema `addons` */
  statusEntries(): AddonStatusEntry[] {
    return this.parts.store.list().map((addon) => ({
      id: addon.manifest.id,
      enabled: addon.enabled,
      status: this.statusOf(addon),
    }));
  }

  /** Status ans WS-Thema `addons`, dann an die Listener; deren Fehler werden nur geloggt */
  publish(): void {
    this.parts.events.publish(ADDONS_TOPIC, { addons: this.statusEntries() });
    for (const listener of this.changeListeners) {
      try {
        listener();
      } catch (err) {
        this.parts.logger.error("addon listener failed", { error: errorMessage(err) });
      }
    }
  }

  /** Pflicht-Addons und Addons, von denen aktive abhängen, bleiben */
  private assertCanDisable(id: string): void {
    if (isRequiredAddon(id))
      throw new AddonError("addon-required", `${id} is a required part of voltgate`, { id });
    assertNotInUse(id, this.parts.store.list());
  }

  private assertCanEnable(addon: InstalledAddon, confirm: boolean): void {
    assertEngine(addon.manifest);
    assertDependenciesActive(addon.manifest, this.parts.store.list());
    const permissions = addon.manifest.permissions ?? {};
    if (needsConfirm(addon) && !confirm) {
      throw new AddonError(
        "confirm-required",
        `${addon.manifest.id} needs confirmation of its permissions`,
        {
          id: addon.manifest.id,
          permissions,
        },
      );
    }
  }

  /** Fehler eines Hooks brechen die Installation nicht ab; der nächste Start versucht es erneut */
  private runInstallHooks(addon: InstalledAddon): void {
    for (const hook of this.installHooks) {
      try {
        hook(addon);
      } catch (err) {
        this.parts.logger.error("device type migration failed", {
          addon: addon.manifest.id,
          error: errorMessage(err),
        });
      }
    }
  }

  /** Texte neu laden, Laufzeit abgleichen, Status melden */
  private async changed(addon: InstalledAddon): Promise<void> {
    await this.parts.i18n.load(addon);
    await this.parts.host.sync(addon.manifest.id);
    this.publish();
  }

  private statusOf(addon: InstalledAddon): AddonStatus {
    const idle = { error: null, restarts: 0, nextRetryAt: null };
    if (!addon.enabled) return { state: "disabled", ...idle };
    if (!hasRuntime(addon)) return { state: "running", ...idle };
    return this.parts.host.status(addon.manifest.id) ?? { state: "stopped", ...idle };
  }

  private toInfo(addon: InstalledAddon): AddonInfo {
    const update = this.updateLookup(addon);
    return {
      ...manifestInfo(addon.manifest),
      tier: addon.tier,
      source: addon.source,
      channel: addon.channel,
      update: update?.version ?? null,
      updateNotes: update?.notes ?? null,
      enabled: addon.enabled,
      installedAt: addon.installedAt,
      confirmRequired: needsConfirm(addon),
      status: this.statusOf(addon),
    };
  }
}

/** Felder der Addon-Info, die nur aus dem Manifest folgen */
function manifestInfo(manifest: AddonManifest) {
  return {
    id: manifest.id,
    version: manifest.version,
    name: manifest.name,
    description: manifest.description,
    license: manifest.license,
    categories: manifest.categories,
    runtime: runtimeOf(manifest),
    engines: manifest.engines,
    dependencies: manifest.dependencies ?? {},
    permissions: manifest.permissions ?? {},
    hasSettings: (manifest.settings?.fields.length ?? 0) > 0,
    required: isRequiredAddon(manifest.id),
    strategies: (manifest.strategies ?? []).map((strategy) => strategy.id),
  };
}

function runtimeOf(manifest: AddonManifest): AddonInfo["runtime"] {
  if (manifest.process) return "process";
  return manifest.worker ? "worker" : "none";
}

/** `history: "write"` und `upload` verlangen eine Bestätigung beim Aktivieren */
function needsConfirm(addon: InstalledAddon): boolean {
  const permissions = addon.manifest.permissions;
  return permissions?.history === "write" || permissions?.upload !== undefined;
}
