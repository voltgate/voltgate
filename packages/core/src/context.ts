// Dienste des Cores, die Server, Regelung und Addon-Host gemeinsam nutzen
import type { Clock } from "@voltgate/sdk";
import type { AddonManager } from "./addons/manager.js";
import type { AuthService } from "./auth/service.js";
import type { CoreConfig } from "./config.js";
import type { Database } from "./db/database.js";
import type { DeviceManager } from "./devices/device-manager.js";
import type { SettingsRepo } from "./db/settings-repo.js";
import type { I18nRegistry } from "./i18n/registry.js";
import type { CoreLogger, LogRing } from "./logger.js";
import type { EventHub } from "./server/events.js";
import type { SiteService } from "./site/service.js";
import type { AssetService } from "./assets/asset-service.js";
import type { HouseService } from "./house/house-service.js";
import type { ControlService } from "./control/service.js";
import type { StrategyService } from "./control/strategies.js";
import type { StrategyTargetService } from "./control/strategy-targets.js";
import type { OutlookService } from "./control/outlook.js";
import type { HistoryService } from "./history/service.js";
import type { LogLevelService } from "./settings/log-level.js";
import type { JournalExport } from "./platform/journal.js";
import type { AllowedHosts } from "./settings/allowed-hosts.js";
import type { SystemSettingsService } from "./settings/system-settings.js";
import type { DiscoveryService } from "./devices/discovery.js";
import type { PlatformService } from "./platform/update-request.js";
import type { NotificationService } from "./notifications/service.js";
import type { EventBus } from "./events/bus.js";
import type { CoreEventSources } from "./events/sources.js";
import type { MarketplaceService } from "./catalog/service.js";
import type { GeocodeService } from "./house/geocode.js";
import type { DashboardService } from "./auth/dashboard-service.js";
import type { FavoriteService } from "./auth/favorite-service.js";
import type { BackupService } from "./backup/service.js";
import type { ViewService } from "./addons/views.js";

export interface CoreContext {
  config: CoreConfig;
  clock: Clock;
  logger: CoreLogger;
  logRing: LogRing;
  /** Log-Level zur Laufzeit (Einstellungen › System) */
  logLevel: LogLevelService;
  /** Download des Journals (→ ADR-038) */
  journal: JournalExport;
  db: Database;
  /** Messreihen und Sitzungen (`history.db`) */
  historyDb: Database;
  settings: SettingsRepo;
  auth: AuthService;
  /** Eigene Domains für die Host-Prüfung */
  hosts: AllowedHosts;
  events: EventHub;
  i18n: I18nRegistry;
  addons: AddonManager;
  devices: DeviceManager;
  /** Abgeleiteter Anlagenbaum */
  site: SiteService;
  /** Etagen, Räume, Stromkreise, Netzgrenzen */
  house: HouseService;
  /** Geräte an Verbindungen */
  assets: AssetService;
  control: ControlService;
  /** Strategien aktiver Addons, Reihenfolge und Config pro Ziel */
  strategies: StrategyService;
  /** Ziele der Strategien lesen und speichern */
  strategyTargets: StrategyTargetService;
  /** Ausblick eines Verbrauchers bzw. Speichers im Modus Smart (Popup der Übersicht) */
  outlook: OutlookService;
  system: SystemSettingsService;
  history: HistoryService;
  discovery: DiscoveryService;
  /** Ereignisse für Addons (Benachrichtigungen) */
  bus: EventBus;
  /** Benachrichtigungen je Gerät: Regeln und Entscheidung beim Senden */
  notifications: NotificationService;
  /** Core-Ereignisse: Gerät nicht erreichbar, Regelung pausiert, Update, Addon-Fehler */
  eventSources: CoreEventSources;
  /** Kataloge, Marketplace, Addon-Updates */
  marketplace: MarketplaceService;
  /** Adresssuche für Haus › Standort (Nominatim über `geocodeUrl`) */
  geocode: GeocodeService;
  /** Favoriten der Benutzer */
  favorites: FavoriteService;
  /** Anordnung der Übersicht je Benutzer */
  dashboard: DashboardService;
  /** Backup der Konfiguration und Snapshot der Historie */
  backup: BackupService;
  /** Views der aktiven Addons für die Shell */
  views: ViewService;
  /** Plattform-Update (Release, Anforderung an den Root-Updater) */
  platform: PlatformService;
  /** Startzeit laut Core-Uhr */
  startedAt: number;
}
