// Worker-Seite der Addon-API: `defineAddon` startet die Laufzeit, sobald der Core das Addon lädt
import type { Clock } from "./clock.js";
import { HttpError } from "./internal/errors.js";
import type { Logger } from "./logger.js";
import type { Scope } from "./schema/api/auth.js";
import type { DiscoveredDevice, MdnsService } from "./schema/discovery.js";
import type { Directive, Reason } from "./schema/control.js";
import type { VoltgateEvent } from "./schema/events.js";
import type {
  AddonHistoryQuery,
  HistoryImport,
  HistoryImportResult,
  HistorySeries,
} from "./schema/history.js";
import type { Location } from "./schema/system-settings.js";
import type { RouteMethod } from "./schema/rpc.js";
import type { SettingValue, SettingValues } from "./schema/settings-schema.js";
import type { StrategyImage, StrategyTargetInput } from "./schema/strategy.js";
import type { StrategyOutlook } from "./schema/outlook.js";
import { connectToCore } from "./worker/transport.js";
import { startRuntime } from "./worker/runtime.js";

export type { Clock, TimerHandle } from "./clock.js";
export type { LogFields, Logger } from "./logger.js";
export type { SettingValue, SettingValues } from "./schema/settings-schema.js";
export type { DiscoveredDevice, MdnsService } from "./schema/discovery.js";
export { HttpError };
export type { BatteryMode, Directive, DirectiveKind, Reason } from "./schema/control.js";
export type { CoreEventName, VoltgateEvent } from "./schema/events.js";
export type {
  AddonHistoryQuery,
  HistoryImport,
  HistoryImportResult,
  HistorySeries,
  ImportDay,
  ImportQuarter,
  ImportSession,
  SeriesPoint,
} from "./schema/history.js";
export { HISTORY_IMPORT_MAX_ROWS } from "./schema/history.js";
export type { OutlookSlot, OutlookStorage, StrategyOutlook } from "./schema/outlook.js";
export type { Location } from "./schema/system-settings.js";
export type {
  ImageCharger,
  ImageConsumer,
  ImageNode,
  ImageReading,
  ImageSlot,
  StrategyImage,
  StrategyTargetInput,
} from "./schema/strategy.js";
export { polledDevice, startPolling, type PolledExtras, type Polling } from "./worker/polling.js";
export {
  changeLog,
  type ChangeFields,
  type ChangeLog,
  type ChangeOptions,
} from "./worker/change-log.js";
export { failureLog, type FailureLog } from "./worker/failure-log.js";
export {
  chargerMaxPower,
  chargerMinPower,
  consumerOf,
  nodeOf,
  readingOf,
  storageOf,
  valueOf,
  type StorageParams,
} from "./worker/image.js";
export { slotAt, slotEnergy, sumSlots, type ValueSlot } from "./slots.js";
export { cheapestSlots, QUARTER_MS, quarters, type PlannedSlot } from "./worker/planning.js";
export {
  buildLoadProfile,
  LoadProfile,
  type LoadProfileOptions,
  type LoadProfileTable,
} from "./worker/load-profile.js";
export {
  addDays,
  atLocalTime,
  dayOf,
  endOfDay,
  parseTimeOfDay,
  startOfDay,
  timeOfDay,
  weekday,
} from "./time.js";
export { sunTimes, type SunTimes } from "./sun.js";

export interface AddonSettings {
  get<T extends SettingValue = SettingValue>(key: string): T | undefined;
  all(): SettingValues;
  /** Ruft `listener` nach jeder Änderung auf; liefert die Abmeldung */
  onChange(listener: (values: SettingValues) => void): () => void;
}

/** Schlüssel-Wert-Speicher des Addons im Core (JSON, max. 1 MB pro Addon) */
export interface AddonKv {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface UploadedFile {
  /** Absoluter Pfad unter `<dataDir>/uploads/` */
  path: string;
  name: string;
  size: number;
}

export interface AddonContext {
  id: string;
  version: string;
  logger: Logger;
  /** Core-Uhr inkl. Zeitraffer (`timeScale`) */
  clock: Clock;
  settings: AddonSettings;
  kv: AddonKv;
  /** Eigener Datenordner `<dataDir>/addon-data/<id>/` */
  dataDir: string;
  /** Hochgeladene Dateien (nur mit `permissions.upload`) */
  onUpload(listener: (file: UploadedFile) => void): () => void;
  /**
   * Standort und Zeitzone aus den Systemeinstellungen; Breite und Länge nur mit
   * `permissions.location: "read"`, sonst `null` (die Zeitzone immer)
   */
  location(): Promise<Location>;
  /** Aggregierte Historie (15 min oder Tag, höchstens 31 Tage), nur lesend */
  history: AddonHistory;
  /** Ereignisse des Cores und anderer Addons empfangen, eigene senden */
  events: AddonEvents;
  /** Meldungen der Geräte zustellen (ab Plattform-API 1.0.0-beta.74) */
  notifications: AddonNotifications;
  /** Texte aller Namensräume (Core und Addons) in eine Sprache übersetzen */
  translate(lang: string, texts: Reason[]): Promise<string[]>;
}

export interface AddonHistory {
  query(query: AddonHistoryQuery): Promise<HistorySeries>;
  /**
   * Fremde Historie übernehmen (braucht `permissions.history: "write"`): ein Block mit höchstens
   * `HISTORY_IMPORT_MAX_ROWS` Zeilen pro Art in einer Transaktion; Vorhandenes wird übersprungen,
   * auch Sitzungen, deren Dauer mindestens zur Hälfte schon aufgezeichnet ist. Ein Tag, den voltgate nur
   * teilweise kennt, wächst mit den neuen Viertelstunden; sie darum vor den Tagen senden
   */
  import(batch: HistoryImport): Promise<HistoryImportResult>;
}

export interface AddonEvents {
  /** Muster: Name (`session.ended`), Präfix (`strategy-plan.*`) oder `*`; liefert die Abmeldung */
  on(pattern: string, listener: (event: VoltgateEvent) => void | Promise<void>): () => void;
  /** Eigenes Ereignis; der Core setzt `<addon-id>.` vor den Namen */
  emit(
    name: string,
    text: Reason,
    data?: Record<string, unknown>,
    options?: EmitOptions,
  ): Promise<void>;
}

export interface EmitOptions {
  /** IDs der betroffenen Geräte, höchstens 20 (ab Plattform-API 1.0.0-beta.74) */
  assets?: string[];
}

export interface AddonNotifications {
  /**
   * Dieses Addon stellt Benachrichtigungen zu und beachtet `VoltgateEvent.notify`. `channels` = so
   * viele Kanäle nehmen Meldungen der Geräte an; nach dem Start und bei jeder Änderung melden. Mit 0
   * verbraucht der Core kein „Nur einmal“.
   */
  status(channels: number): Promise<void>;
}

export interface RouteRequest {
  method: RouteMethod;
  path: string;
  params: Record<string, string>;
  query: Record<string, string>;
  body?: unknown;
}

/** Antwort mit eigenem Status; ein anderer Rückgabewert ist der Body mit Status 200 */
export interface RouteReply {
  readonly reply: true;
  status: number;
  body?: unknown;
}

export interface RouteDef {
  /** Nötige Stufe des Aufrufers */
  scope: Scope;
  handler(request: RouteRequest, ctx: AddonContext): unknown;
}

/** Schlüssel `"<METHODE> <pfad>"`, z. B. `"GET /items/:id"` */
export type RouteTable = Record<`${RouteMethod} /${string}`, RouteDef>;

/** Optionen einer Meldung über `publish` */
export interface PublishOptions {
  /**
   * Zeitpunkt der Messung (ms); ohne Angabe jetzt. Ein Zeitpunkt in der Zukunft gilt als jetzt; eine
   * ältere Meldung überschreibt keinen neueren Wert.
   */
  ts?: number;
}

/**
 * Zugang eines Geräts zum Core; `publish` meldet Werte mit der aktuellen Zeit bzw. dem Zeitpunkt
 * der Messung (`options.ts`)
 */
export interface DeviceContext {
  id: string;
  type: string;
  /**
   * Was diese Verbindung kann: erkannt beim Test und je Verbindung gespeichert (⊆ `provides` des
   * Typs); im Test selbst (`test()`) die des Typs. Nur diese Capabilities veröffentlichen.
   */
  provides: readonly string[];
  /** Logger mit `device=<id>` */
  logger: Logger;
  clock: Clock;
  addon: AddonContext;
  /**
   * Neue Werte einer Capability (alle oder einige Datenpunkte). Mit `options.ts` zählen Alterung
   * (`staleAfter`) und Höchstalter der Regelung ab dem Zeitpunkt der Messung.
   */
  publish(capability: string, values: Record<string, unknown>, options?: PublishOptions): void;
  /** Erreichbarkeit; bei `error` gelten alle Datenpunkte des Geräts als `error` */
  status(state: "ok" | "error", message?: string): void;
  /**
   * Feste Kennung des Geräts, die bei jeder Verbindung gleich bleibt: normalisierte MAC oder
   * Seriennummer, nie Name, Hostname oder IP (höchstens 80 Zeichen). Der Core vergleicht sie mit
   * der gespeicherten; antwortet unter der Adresse ein anderes Gerät, schaltet er es nicht. Sendet
   * nur bei einer Änderung, darf also bei jeder Abfrage aufgerufen werden. Braucht einen Core ab
   * Plattform-API `1.0.0-beta.50`.
   */
  identity(value: string): void;
}

/** Ergebnis von „Verbindung testen“; `message` ist ein i18n-Schlüssel mit Parametern */
export interface TestResult {
  ok: boolean;
  message: { key: string; params?: Record<string, string | number> };
  details?: Record<string, unknown>;
  /** Was das Gerät kann (⊆ `provides` des Typs, nicht leer); ohne gelten die des Typs */
  provides?: string[];
  /** Modell im Klartext, höchstens 80 Zeichen (z. B. „Shelly Plus Plug S“) */
  model?: string;
  /** Feste Kennung wie bei `ctx.identity` (MAC oder Seriennummer); wird beim Speichern bestätigt */
  identity?: string;
}

export interface DeviceHandle {
  start?(): void | Promise<void>;
  stop?(): void | Promise<void>;
  /** Befehl einer Capability; bestätigt ist er, wenn das Gerät den neuen Zustand meldet */
  command?(capability: string, name: string, args: Record<string, unknown>): void | Promise<void>;
  /** Prüft die Verbindung (ohne `start`) */
  test?(): TestResult | Promise<TestResult>;
}

/** Gerätetyp; der Schlüssel in `devices` ist `type` aus dem Manifest */
export interface DeviceType<C extends SettingValues = SettingValues> {
  create(ctx: DeviceContext, config: C): DeviceHandle | Promise<DeviceHandle>;
}

type MaybePromise<T> = T | Promise<T>;

/** Discovery des Addons; die Service-Typen und `scan` nennt das Manifest unter `discovery` */
export interface DiscoverDef {
  /** Erkennt einen mDNS-Treffer; `null`, wenn er kein unterstütztes Gerät ist */
  identify?(service: MdnsService, ctx: AddonContext): MaybePromise<DiscoveredDevice | null>;
  /** Eigene Suche (z. B. Broadcast); liefert alle gefundenen Geräte */
  scan?(ctx: AddonContext): MaybePromise<DiscoveredDevice[]>;
}

/**
 * Strategie; der Schlüssel in `strategies` ist `id` aus dem Manifest. `evaluate` läuft in jedem
 * Regelzyklus für die aktiven Ziele und liefert Vorgaben mit Begründung; nach 2 s verfallen sie.
 */
export interface Strategy {
  evaluate(
    image: StrategyImage,
    targets: StrategyTargetInput[],
    now: number,
    ctx: AddonContext,
  ): MaybePromise<Directive[]>;
  /**
   * Optional (ab Plattform-API 1.0.0-beta.53): geplante Zeiten für ein Ziel in den nächsten 24 h,
   * für das Popup „Verhalten im Modus Smart“ der Übersicht und die Vorschau des Gerätedetails. Der
   * Core ruft sie nur auf Abruf auf (nie im Regelzyklus), mit dem Abbild des letzten Zyklus und
   * Timeout 2 s; Zeiten außerhalb der 24 h schneidet er ab. `target.config` kann ein noch nicht
   * gespeicherter Entwurf sein: Rechne aus der Config und ändere keinen Zustand der Planung (Caches
   * erlaubt). `slots` im Format der Vorgaben (`kind`, bei `min-power` die Leistung, bei
   * `battery-mode` der Modus), `note` die Kurzinfo zur Einstellung (z. B. „An ab 90 % Ladestand“),
   * `deadline` (ab 1.0.0-beta.59) das Ziel in ms. `null` = nichts geplant. Ohne die Methode zeigt
   * das Popup „Kein Zeitplan“. Eine Erklärung, keine Zusage: Die Regelung entscheidet jeden Zyklus
   * neu.
   */
  outlook?(
    target: StrategyTargetInput,
    image: StrategyImage,
    now: number,
    ctx: AddonContext,
  ): MaybePromise<StrategyOutlook | null>;
}

export interface AddonDefinition {
  start?(ctx: AddonContext): void | Promise<void>;
  stop?(): void | Promise<void>;
  routes?: RouteTable;
  devices?: Record<string, DeviceType<never>>;
  strategies?: Record<string, Strategy>;
  discover?: DiscoverDef;
}

export function reply(status: number, body?: unknown): RouteReply {
  return { reply: true, status, body };
}

/** Definiert das Addon; im Worker bzw. Sidecar verbindet es sich mit dem Core */
export function defineAddon(definition: AddonDefinition): AddonDefinition {
  const transport = connectToCore();
  if (transport) startRuntime(definition, transport);
  return definition;
}
