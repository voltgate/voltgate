// Marketplace: Kataloge verwalten, Einträge suchen, Plan berechnen, installieren und aktualisieren.
// Die Indizes werden beim Start und stündlich im Hintergrund geladen, damit die Addon-Liste
// verfügbare Updates ohne Netzabruf zeigt.
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { errorMessage } from "@voltgate/sdk/internal";
import type {
  AddonInfo,
  CatalogAddBody,
  CatalogChannel,
  CatalogInfo,
  MarketplaceCatalogError,
  MarketplaceDeviceTypeList,
  MarketplaceEntry,
  MarketplaceQuery,
  PlanStep,
} from "@voltgate/sdk/schema";
import { AddonError } from "../addons/errors.js";
import type { AddonManager } from "../addons/manager.js";
import type { InstalledAddon } from "../addons/store.js";
import type { CoreLogger } from "../logger.js";
import { API_VERSION } from "../version.js";
import type { CatalogsRepo } from "./catalogs-repo.js";
import {
  catalogOffers,
  discoveryOffers,
  marketplaceDeviceTypes,
  type DiscoveryOffer,
} from "./device-types.js";
import { PlanInstaller } from "./install.js";
import { resolvePlan, type ResolvedStep } from "./resolve.js";
import type { CatalogSource } from "./source.js";
import { marketplaceEntries, updateOf, type AddonUpdate } from "./status.js";
import { channelOf, type LoadedCatalog } from "./view.js";

const REFRESH_MS = 3_600_000;

export interface MarketplaceOptions {
  repo: CatalogsRepo;
  source: CatalogSource;
  manager: AddonManager;
  clock: Clock;
  logger: CoreLogger;
  fetch?: typeof fetch;
  /** Plattform-API für `engines.voltgate` (Tests) */
  api?: string;
}

export class MarketplaceService {
  private readonly installer: PlanInstaller;
  private readonly loadedListeners: (() => void)[] = [];
  private timer: TimerHandle | null = null;
  private stopped = false;

  constructor(private readonly opts: MarketplaceOptions) {
    const { manager, logger, fetch } = opts;
    this.installer = new PlanInstaller({ manager, logger, fetch });
    manager.setUpdateLookup((addon) => this.updateOf(addon));
  }

  private get api(): string {
    return this.opts.api ?? API_VERSION;
  }

  /** Lädt alle Indizes jetzt und danach stündlich */
  start(): void {
    this.stopped = false;
    const refresh = () => void this.refresh();
    refresh();
    this.timer ??= this.opts.clock.setInterval(refresh, REFRESH_MS);
  }

  /** Ein noch laufender Abruf endet danach ohne Zugriff auf die (bald geschlossene) Datenbank */
  stop(): void {
    this.stopped = true;
    this.timer?.cancel();
    this.timer = null;
  }

  catalogs(): CatalogInfo[] {
    return this.opts.repo.list().map((catalog) => this.opts.source.info(catalog));
  }

  /** Lädt alle Kataloge neu (Fehler stehen danach am jeweiligen Katalog); nach `stop` leer */
  async refresh(): Promise<CatalogInfo[]> {
    try {
      await this.loadAll(true);
      if (this.stopped) return [];
      this.notifyLoaded();
    } catch (err) {
      const level = this.stopped ? "debug" : "error";
      this.opts.logger[level]("catalog refresh failed", { error: errorMessage(err) });
      if (this.stopped) return [];
    }
    return this.catalogs();
  }

  /** Nach jedem Laden der Indizes (Start, stündlich, `refresh`) */
  onIndexesLoaded(listener: () => void): void {
    this.loadedListeners.push(listener);
  }

  /** Addons aus den Katalogen mit mDNS-Typen, nur aus dem Cache (ohne Netzabruf) */
  discoveryOffers(): DiscoveryOffer[] {
    const offers = catalogOffers(this.cachedLoaded(), this.opts.manager.store.list(), this.api);
    return discoveryOffers(offers);
  }

  /** Fremder Katalog nach Bestätigung; der Index muss sofort laden und gültig signiert sein */
  async addCatalog(body: CatalogAddBody): Promise<CatalogInfo> {
    if (body.confirm !== true) {
      throw new AddonError("confirm-required", "Adding a third-party catalog needs confirmation", {
        url: body.url,
      });
    }
    const catalog = this.opts.repo.add(body.url, body.publicKey);
    try {
      await this.opts.source.verify(catalog);
    } catch (err) {
      this.removeCatalog(catalog.id);
      throw err;
    }
    this.opts.logger.info("catalog added", { catalog: catalog.id, url: catalog.url });
    return this.opts.source.info(catalog);
  }

  /** Installierte Addons aus dem Katalog bleiben, bekommen aber keine Updates mehr */
  removeCatalog(id: string): void {
    this.opts.repo.remove(id);
    this.opts.source.forget(id);
    this.opts.logger.info("catalog removed", { catalog: id });
  }

  async entries(query: MarketplaceQuery): Promise<MarketplaceEntry[]> {
    const loaded = await this.loadAll(false);
    const context = { api: this.api, now: this.opts.clock.now() };
    return marketplaceEntries(loaded, this.opts.manager.store.list(), query, context);
  }

  /** Gerätetypen installierbarer Addons; Fehler eingerichteter Kataloge stehen in `errors` */
  async deviceTypes(): Promise<MarketplaceDeviceTypeList> {
    const loaded = await this.loadAll(false);
    const offers = catalogOffers(loaded, this.opts.manager.store.list(), this.api);
    return { types: marketplaceDeviceTypes(offers), errors: this.catalogErrors() };
  }

  async plan(id: string, channel: CatalogChannel = "stable"): Promise<PlanStep[]> {
    return (await this.resolve(id, channel)).map(withoutRelease);
  }

  /** Installiert bzw. aktualisiert das Addon samt Abhängigkeiten; der Kanal wird gemerkt */
  async install(id: string, channel: CatalogChannel = "stable", confirm = false) {
    const plan = await this.resolve(id, channel);
    return this.installer.run(plan, confirm);
  }

  /** Update im gewählten Kanal des Addons */
  async update(id: string, confirm = false): Promise<AddonInfo[]> {
    const addon = this.opts.manager.store.get(id);
    return this.install(id, channelOf(addon.channel), confirm);
  }

  setChannel(id: string, channel: CatalogChannel): AddonInfo {
    this.opts.manager.store.setChannel(id, channel);
    this.opts.logger.info("addon channel changed", { addon: id, channel });
    return this.opts.manager.info(id);
  }

  private async resolve(id: string, channel: CatalogChannel): Promise<ResolvedStep[]> {
    const loaded = await this.loadAll(false);
    const installed = this.opts.manager.store.list();
    return resolvePlan({ loaded, installed, api: this.api }, id, channel);
  }

  /** Abgelehnte bzw. nicht erreichbare Kataloge; ohne Public Key gilt einer als nicht eingerichtet */
  private catalogErrors(): MarketplaceCatalogError[] {
    return this.opts.repo.list().flatMap((catalog) => {
      if (catalog.publicKey === null) return [];
      const info = this.opts.source.info(catalog);
      return info.state === "error" ? [{ catalog: catalog.id, error: info.error ?? "" }] : [];
    });
  }

  /** Kataloge mit gültigem Index; abgelehnte fehlen (der Fehler steht am Katalog) */
  private async loadAll(refresh: boolean): Promise<LoadedCatalog[]> {
    const catalogs = this.opts.repo.list();
    const indexes = await Promise.all(catalogs.map((c) => this.opts.source.index(c, refresh)));
    return catalogs.flatMap((catalog, i) => {
      const index = indexes[i];
      return index ? [{ catalog, index }] : [];
    });
  }

  /** Zuletzt geladene Indizes (auch abgelaufen) ohne Abruf */
  private cachedLoaded(): LoadedCatalog[] {
    return this.opts.repo.list().flatMap((catalog) => {
      const index = this.opts.source.cachedIndex(catalog);
      return index ? [{ catalog, index }] : [];
    });
  }

  private updateOf(addon: InstalledAddon): AddonUpdate | null {
    return updateOf(this.cachedLoaded(), addon, this.api);
  }

  /** Fehler eines Listeners stören das Laden nicht */
  private notifyLoaded(): void {
    for (const listener of this.loadedListeners) {
      try {
        listener();
      } catch (err) {
        this.opts.logger.error("catalog listener failed", { error: errorMessage(err) });
      }
    }
  }
}

function withoutRelease({ release: _release, ...step }: ResolvedStep): PlanStep {
  return step;
}
