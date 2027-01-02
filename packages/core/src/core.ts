// Aufbau und Abbau des Cores: Uhr, Logger, Datenbank, Dienste, HTTP-Server
import type { Clock } from "@voltgate/sdk";
import { join } from "node:path";
import { createAddons } from "./addons/create.js";
import { installBundled } from "./addons/bundled.js";
import { AuthService } from "./auth/service.js";
import { DashboardService } from "./auth/dashboard-service.js";
import { FavoriteService } from "./auth/favorite-service.js";
import { BackupService } from "./backup/service.js";
import { ViewService } from "./addons/views.js";
import { createClock, effectiveStartTime, effectiveTimeScale } from "./clock.js";
import { appDir, type CoreConfig } from "./config.js";
import type { CoreContext } from "./context.js";
import { openDatabase } from "./db/database.js";
import { createDevices } from "./devices/create.js";
import { migrate } from "./db/migrate.js";
import { VOLTGATE_MIGRATIONS } from "./db/migrations/voltgate/index.js";
import { SettingsRepo } from "./db/settings-repo.js";
import { I18nRegistry } from "./i18n/registry.js";
import { type CoreLogger, createLogger, LogRing, type LogSink } from "./logger.js";
import { type AppOptions, createApp } from "./server/app.js";
import { EventHub } from "./server/events.js";
import { closeHttp } from "./server/shutdown.js";
import type { App } from "./server/types.js";
import { SiteService } from "./site/service.js";
import { NotificationRuleRepo } from "./notifications/rule-repo.js";
import { NotificationService } from "./notifications/service.js";
import { AssetRepo } from "./assets/asset-repo.js";
import { AssetService } from "./assets/asset-service.js";
import { HouseService } from "./house/house-service.js";
import { GeocodeService } from "./house/geocode.js";
import { OutlookService } from "./control/outlook.js";
import { ControlService, type ControlServiceOptions } from "./control/service.js";
import { StrategyRepo } from "./control/strategy-repo.js";
import { StrategyService } from "./control/strategies.js";
import { StrategyTargetService } from "./control/strategy-targets.js";
import { historyMigrations } from "./db/migrations/history/index.js";
import { HistoryService } from "./history/service.js";
import { LogLevelService } from "./settings/log-level.js";
import { AllowedHosts } from "./settings/allowed-hosts.js";
import { SystemSettingsService } from "./settings/system-settings.js";
import { DiscoveryService } from "./devices/discovery.js";
import { BonjourBrowser, FileMdnsBrowser, type MdnsBrowser } from "./devices/mdns.js";
import { JournalExport } from "./platform/journal.js";
import { ReleaseChecker } from "./platform/release.js";
import {
  defaultPlatformPaths,
  PlatformService,
  type PlatformPaths,
} from "./platform/update-request.js";
import { VERSION } from "./version.js";
import { AddonAccessService } from "./addons/addon-access.js";
import { registerCoreMethods } from "./addons/core-methods.js";
import { AddonEventRouter } from "./events/addon-events.js";
import { EventBus } from "./events/bus.js";
import { CoreEventSources, emitSession } from "./events/sources.js";
import type { SessionRecord } from "./history/sessions.js";
import { CatalogsRepo } from "./catalog/catalogs-repo.js";
import type { DiscoveryOffer } from "./catalog/device-types.js";
import { MarketplaceService } from "./catalog/service.js";
import { CatalogSource } from "./catalog/source.js";
import { CATALOG_URL, OFFICIAL_CATALOG_KEY } from "@voltgate/sdk/internal";
import { journalStreamOf } from "@voltgate/sdk/internal/node";

export interface CoreOverrides {
  clock?: Clock;
  logSink?: LogSink;
  /** `:memory:` statt `<dataDir>/voltgate.db` und `history.db` (Tests, API-Snapshot) */
  inMemory?: boolean;
  /** mDNS-Quelle der Discovery (Tests) */
  mdns?: MdnsBrowser;
  /** Pfade von Updater, Path-Unit, Status und Anforderung (Tests) */
  platformPaths?: PlatformPaths;
  /** fetch für release.json, Katalog-Indizes, Addon-Pakete und Adresssuche (Tests) */
  fetch?: typeof fetch;
  /** Download des Journals (Tests; sonst nur unter systemd verfügbar) */
  journal?: JournalExport;
}

export interface Core {
  ctx: CoreContext;
  app: App;
  /** Hört auf `host:port`; liefert die tatsächliche Adresse */
  listen(): Promise<string>;
  stop(): Promise<void>;
}

/** Öffnet Datenbank und Dienste (ohne HTTP) */
export function createContext(config: CoreConfig, overrides: CoreOverrides = {}): CoreContext {
  const { clock, logRing, logger } = createLogging(config, overrides);
  const { db, historyDb } = openDatabases(config, overrides, logger);
  const settings = new SettingsRepo(db);
  const { journal, logLevel } = createDiagnostics(config, overrides, { settings, clock, logger });
  const base = { config, clock, logger, logRing, db, historyDb, settings, startedAt: clock.now() };
  const mdns = overrides.mdns ?? createMdnsBrowser(config, clock, logger);
  const platform = createPlatform(config, overrides, clock, logger);
  const { services, marketplace } = createServicesAndMarketplace(base, mdns, overrides.fetch);
  const geocode = createGeocode(config, clock, logger, overrides.fetch);
  const front = createFrontServices(base, services);
  const outlook = new OutlookService({ ...services, clock });
  services.strategies.onChanged((node) => outlook.forget(node));
  logLevel.onChange((level) => services.addons.host.setLogLevel(level));
  const all = {
    ...{ ...base, ...services, ...front, outlook, platform, marketplace, geocode },
    ...{ logLevel, journal },
  };
  return { ...all, eventSources: createEvents(all) };
}

/** Dienste und Marketplace; die Discovery entsteht vorher und liest die Angebote erst beim Aufruf */
function createServicesAndMarketplace(
  base: Omit<ServiceBase, "mdns" | "offers">,
  mdns: MdnsBrowser,
  fetch?: typeof globalThis.fetch,
) {
  const late: { marketplace?: MarketplaceService } = {};
  const offers = () => late.marketplace?.discoveryOffers() ?? [];
  const services = createServices({ ...base, mdns, offers });
  const marketplace = createMarketplace(base, services.addons, fetch);
  late.marketplace = marketplace;
  connectDiscovery(services, marketplace);
  return { services, marketplace };
}

/** Neu suchen, wenn sich laufende Addons oder die Angebote der Kataloge ändern */
function connectDiscovery(
  services: Pick<CoreContext, "addons" | "discovery">,
  marketplace: MarketplaceService,
): void {
  services.addons.onChanged(() => services.discovery.addonsChanged());
  marketplace.onIndexesLoaded(() => services.discovery.offersChanged());
}

/** Uhr (mit Zeitraffer und Startzeit) und Logger mit Ringpuffer für die Log-Ansicht */
function createLogging(config: CoreConfig, overrides: CoreOverrides) {
  const clock =
    overrides.clock ??
    createClock(effectiveTimeScale(config.timeScale), effectiveStartTime(config.startTime));
  const logRing = new LogRing();
  const logger = createLogger({
    level: config.logLevel,
    now: () => clock.now(),
    sink: overrides.logSink,
    ring: logRing,
  });
  return { clock, logRing, logger };
}

/**
 * Log-Level zur Laufzeit; der Logger übernimmt den wirksamen Level sofort, Addons lesen ihn beim
 * Start aus dem Logger und bekommen Änderungen über `log.level`
 */
/** Journal-Download und Log-Level zur Laufzeit (→ ADR-038) */
function createDiagnostics(
  config: CoreConfig,
  overrides: CoreOverrides,
  deps: { settings: SettingsRepo; clock: Clock; logger: CoreLogger },
): { journal: JournalExport; logLevel: LogLevelService } {
  const { settings, clock, logger } = deps;
  const journal =
    overrides.journal ?? new JournalExport({ available: journalStreamOf(), clock, logger });
  const logLevel = new LogLevelService({
    ...{ settings, clock, logger, floor: config.logLevel },
    journal: journal.available,
  });
  logger.setLevel(logLevel.level());
  logLevel.onChange((level) => logger.setLevel(level));
  return { journal, logLevel };
}

/** Ereignisse: an Addons weiterleiten, Methoden für Addons, Quellen der Core-Ereignisse */
function createEvents(
  ctx: Omit<CoreContext, "eventSources" | "logRing" | "startedAt">,
): CoreEventSources {
  const { bus, addons, i18n, system, history, logger, notifications } = ctx;
  const assets = ctx.assets.repo;
  const router = new AddonEventRouter({ bus, host: addons.host, assets, logger });
  const access = new AddonAccessService({ store: addons.store, system, history, logger });
  registerCoreMethods({ host: addons.host, router, i18n, access, notifications });
  const sources = new CoreEventSources({ ...ctx, assets, host: addons.host });
  notifications.setRuns(sources.runs);
  return sources;
}

function createPlatform(
  config: CoreConfig,
  overrides: CoreOverrides,
  clock: Clock,
  logger: CoreLogger,
): PlatformService {
  const { releaseUrl, releaseKey } = config;
  const releases = new ReleaseChecker({
    releaseUrl,
    releaseKey,
    clock,
    logger,
    fetch: overrides.fetch,
  });
  const paths = overrides.platformPaths ?? defaultPlatformPaths(appDir("."));
  return new PlatformService({ currentVersion: VERSION, releases, paths, clock, logger });
}

/** Adresssuche über `geocodeUrl` (leer = aus) */
function createGeocode(
  config: CoreConfig,
  clock: Clock,
  logger: CoreLogger,
  fetch?: typeof globalThis.fetch,
): GeocodeService {
  return new GeocodeService({ url: config.geocodeUrl, version: VERSION, clock, logger, fetch });
}

/** Offizieller Katalog aus config.json bzw. Projekt, fremde aus voltgate.db */
function createMarketplace(
  base: Pick<CoreContext, "config" | "db" | "clock" | "logger">,
  manager: CoreContext["addons"],
  fetch?: typeof globalThis.fetch,
): MarketplaceService {
  const { config, db, clock, logger } = base;
  const official = {
    url: config.catalogUrl ?? CATALOG_URL,
    publicKey: config.catalogKey ?? (OFFICIAL_CATALOG_KEY || null),
  };
  const repo = new CatalogsRepo(db, official, clock);
  const source = new CatalogSource({ clock, logger, fetch });
  return new MarketplaceService({ repo, source, manager, clock, logger, fetch });
}

/** voltgate.db und history.db auf dem neuesten Schema (bricht bei einem neueren Schema ab) */
function openDatabases(config: CoreConfig, overrides: CoreOverrides, logger: CoreLogger) {
  const db = openDb(config, overrides, "voltgate.db");
  const { notes } = migrate(db, VOLTGATE_MIGRATIONS);
  const historyDb = openDb(config, overrides, "history.db");
  // Die Zeitzone aus voltgate.db bestimmt die Tagesgrenzen der Migrationen von history.db
  const timezone = new SystemSettingsService(new SettingsRepo(db), logger).timezone();
  const history = migrate(historyDb, historyMigrations(timezone));
  for (const note of [...notes, ...history.notes]) logger[note.level](note.msg, note.fields);
  return { db, historyDb };
}

function openDb(config: CoreConfig, overrides: CoreOverrides, file: string) {
  return openDatabase(overrides.inMemory ? ":memory:" : join(config.dataDir, file));
}

type ServiceBase = Pick<
  CoreContext,
  "config" | "db" | "historyDb" | "clock" | "logger" | "settings"
> & { mdns: MdnsBrowser; offers: () => DiscoveryOffer[] };

/** Regelung mit der Zeitzone des Hauses */
function createControl(
  { settings, clock, logger }: ServiceBase,
  parts: Pick<ControlServiceOptions, "site" | "devices" | "events" | "strategies"> & {
    system: SystemSettingsService;
  },
): ControlService {
  const { system, ...services } = parts;
  const timezone = () => system.timezone();
  return new ControlService({ settings, clock, logger, timezone, ...services });
}

/** Dienste, die von Datenbank, Uhr, Logger und Einstellungen abhängen */
function createServices(base: ServiceBase) {
  const events = new EventHub(base.logger);
  const i18n = new I18nRegistry();
  const addons = createAddons({ ...base, events, i18n });
  const devices = createDevices({ ...base, events, addons });
  const { clock, logger, settings } = base;
  const { house, assets, site } = createHouse(base, devices, events, addons);
  const system = new SystemSettingsService(settings, logger);
  const strategies = createStrategies(base, addons, devices, system);
  const control = createControl(base, { site, devices, events, strategies, system });
  assets.setControl(control);
  const auth = new AuthService({ db: base.db, clock, settings, logger });
  const notifications = createNotifications(base, { assets, devices, strategies, events, addons });
  const decide = notifications.decide.bind(notifications);
  const bus = new EventBus({ clock, logger, decide });
  const history = createHistory(base, { site, control, devices, system, house }, bus);
  const discovery = createDiscovery({ ...base, addons, devices, events });
  const services = { auth, events, i18n, addons, devices, site, control, strategies, system };
  return { ...services, house, assets, history, discovery, bus, notifications };
}

/** Benachrichtigungen je Gerät; der `RunMonitor` folgt in `createEvents` */
function createNotifications(
  base: ServiceBase,
  deps: Pick<CoreContext, "assets" | "devices" | "strategies" | "events" | "addons">,
): NotificationService {
  const { devices, strategies, events, addons } = deps;
  return new NotificationService({
    ...{ rules: new NotificationRuleRepo(base.db), assets: deps.assets.repo, devices, strategies },
    ...{ host: addons.host, events, logger: base.logger },
  });
}

/** Dienste, die nur der Server nutzt: Favoriten, Übersicht, Backup, Views, Domains, Strategie-Ziele */
function createFrontServices(
  base: Pick<CoreContext, "config" | "db" | "historyDb" | "clock" | "logger" | "settings">,
  deps: Pick<
    CoreContext,
    "auth" | "events" | "assets" | "history" | "addons" | "site" | "devices" | "strategies"
  >,
) {
  const { auth, events, assets, site, strategies } = deps;
  const favorites = new FavoriteService({
    ...{ favorites: auth.favorites, users: auth.users },
    assets: assets.repo,
    events,
  });
  const views = createViews(deps);
  const dashboard = new DashboardService(auth.dashboards);
  const hosts = new AllowedHosts(base.settings, base.config.allowedHosts);
  const strategyTargets = new StrategyTargetService({ strategies, site, logger: base.logger });
  const backup = createBackup(base, deps);
  return { favorites, dashboard, backup, views, hosts, strategyTargets };
}

function createViews(deps: Pick<CoreContext, "addons" | "site" | "devices">): ViewService {
  const { addons, site, devices } = deps;
  return new ViewService({
    addons: () => addons.store.list(),
    siteNodes: () => site.get().nodes,
    devices: () => devices.list(),
  });
}

function createBackup(
  base: Pick<CoreContext, "config" | "db" | "historyDb" | "clock" | "logger">,
  deps: Pick<CoreContext, "auth" | "history" | "addons">,
): BackupService {
  const { db, historyDb, clock, logger } = base;
  return new BackupService({
    ...{ db, historyDb, dataDir: base.config.dataDir, addons: deps.addons.store, auth: deps.auth },
    ...{ history: deps.history, clock, logger },
  });
}

/** Haus, Geräte und der daraus abgeleitete Baum; jede Änderung leitet ihn neu ab */
function createHouse(
  base: ServiceBase,
  devices: CoreContext["devices"],
  events: CoreContext["events"],
  addons: CoreContext["addons"],
) {
  const { db, clock, logger } = base;
  const house = new HouseService({ db, assets: new AssetRepo(db), logger });
  const assets = new AssetService({ db, house: house.repo, devices, clock, logger });
  const site = new SiteService({ assets: assets.repo, house: house.repo, devices, events, clock });
  const refresh = () => site.refresh();
  house.onChanged(refresh);
  assets.onChanged(refresh);
  addons.onChanged(refresh);
  // Neue Capabilities einer Verbindung: Baum und Dienst-Geräte neu ableiten
  devices.onChanged(() => {
    assets.ensureServiceAssets();
    refresh();
  });
  return { house, assets, site };
}

/** Historie; Beginn und Ende von Sitzungen gehen als Ereignisse auf den Bus */
function createHistory(
  base: ServiceBase,
  deps: Pick<CoreContext, "site" | "control" | "devices" | "system" | "house">,
  bus: EventBus,
): HistoryService {
  const onSession = (kind: "started" | "ended", record: SessionRecord) =>
    emitSession(bus, kind, record);
  const { clock, logger } = base;
  const { house, ...services } = deps;
  const feedIn = () => house.repo.feedIn();
  const options = { ...services, feedIn, clock, logger, onSession };
  return new HistoryService({ ...options, db: base.historyDb });
}

/** Strategien der aktiven Addons; Zeitzone aus den Systemeinstellungen, Tarif und Prognose anlagenweit */
function createStrategies(
  base: ServiceBase,
  addons: CoreContext["addons"],
  devices: CoreContext["devices"],
  system: SystemSettingsService,
): StrategyService {
  const { clock, logger, settings } = base;
  return new StrategyService({
    ...{ addons, repo: new StrategyRepo(base.db, settings), clock, logger },
    timezone: () => system.timezone(),
    siteWide: (capability) => devices.datapoints.entries({ capability }),
  });
}

function createDiscovery(
  deps: Pick<CoreContext, "addons" | "devices" | "events" | "settings" | "clock" | "logger"> & {
    mdns: MdnsBrowser;
    offers: () => DiscoveryOffer[];
  },
): DiscoveryService {
  const { addons, devices, events, settings, clock, logger, offers } = deps;
  const discovery = new DiscoveryService({
    ...{ addons, browser: deps.mdns, settings, events, clock, logger, offers },
    knownAddresses: () => devices.knownAddresses(),
  });
  // Eine neue Verbindung ist bekannt: die Liste ohne ihren Treffer veröffentlichen
  devices.onCreated(() => discovery.publish());
  return discovery;
}

/** Datei-Quelle nur außerhalb von Produktion (wie `startTime`) */
function createMdnsBrowser(config: CoreConfig, clock: Clock, logger: CoreLogger): MdnsBrowser {
  if (config.mdnsFile && process.env.NODE_ENV !== "production")
    return new FileMdnsBrowser(config.mdnsFile);
  return new BonjourBrowser(clock, logger);
}

export async function createCore(
  config: CoreConfig,
  overrides: CoreOverrides = {},
  appOptions: AppOptions = {},
): Promise<Core> {
  const ctx = createContext(config, overrides);
  try {
    const app = await createApp(ctx, appOptions);
    await startAddons(ctx);
    return {
      ctx,
      app,
      listen: () => app.listen({ host: config.host, port: config.port }),
      stop: () => stopCore(ctx, app),
    };
  } catch (err) {
    closeDatabases(ctx);
    throw err;
  }
}

/** Mitgelieferte Addons installieren bzw. aktualisieren, dann aktive Addons starten */
async function startAddons(ctx: CoreContext): Promise<void> {
  await installBundled(ctx.addons, ctx.config.bundledAddonsDir, ctx.logger);
  await ctx.addons.retire();
  ctx.devices.start();
  ctx.site.start();
  await ctx.addons.start();
  ctx.assets.ensureServiceAssets();
  ctx.site.refresh();
  ctx.marketplace.start();
  ctx.control.start();
  ctx.history.start();
  ctx.discovery.start();
  ctx.eventSources.start();
  ctx.logLevel.start();
  ctx.logger.info("control started", { dryRun: ctx.control.settings().dryRun });
}

async function stopCore(ctx: CoreContext, app: App): Promise<void> {
  try {
    // Echtzeit: Das Limit gilt auch im Zeitraffer; ein Fehler oder Hängen hält die Regelung nicht
    // vom Zurücksetzen der Speicher ab (→ ADR-015)
    await closeHttp(app, ctx.logger, createClock(1));
    ctx.eventSources.stop();
    ctx.logLevel.stop();
    ctx.marketplace.stop();
    ctx.discovery.stop();
    // Vor den Addons: Speicher gehen noch über ihre Worker auf `normal` (→ ADR-015)
    await ctx.control.shutdown();
    ctx.history.stop();
    ctx.site.stop();
    await ctx.addons.stop();
    ctx.devices.stop();
  } finally {
    closeDatabases(ctx);
  }
}

export function closeDatabases(ctx: CoreContext): void {
  ctx.historyDb.close();
  ctx.db.close();
}
