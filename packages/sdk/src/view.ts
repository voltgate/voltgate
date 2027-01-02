// View-Seite der Addon-API: Kontext der Shell, typisierte Slot-Properties und LiveController
import type { CardOptions } from "./schema/api/dashboard.js";
import type { DeviceInfo } from "./schema/api/devices.js";
import type { SessionInfo } from "./schema/api/system.js";
import type { ConsumerStatus } from "./schema/control.js";
import type { WsFilter, WsTopic } from "./schema/api/ws.js";
import type { ViewSlot } from "./schema/manifest.js";
import type { SettingValue } from "./schema/settings-schema.js";
import type { SiteNode } from "./schema/site.js";

export { liveConsumption, liveSoc, liveTotal, type LiveTotal } from "./live-totals.js";
export { slotAt, slotEnergy, sumSlots, type ValueSlot } from "./slots.js";
export { energyRatios, type EnergyRatios } from "./energy-ratios.js";
export { feedInPriceAt } from "./feed-in.js";
export { mergeDatapoints } from "./datapoints.js";
export { controlledConsumers } from "./consumers.js";
export { addDays, dayOf, endOfDay, startOfDay, timeOfDay } from "./time.js";
export { sunTimes, type SunTimes } from "./sun.js";
export {
  canSetNotification,
  canSetTarget,
  canSwitch,
  grantable,
  type SwitchAsset,
  type SwitchSession,
} from "./access.js";

export type Theme = "light" | "dark";

export interface ViewApiInit {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** JSON-Body */
  body?: unknown;
  /** Datei als `application/octet-stream` statt JSON, z. B. für `/api/v1/addons/<id>/uploads` */
  upload?: Blob;
}

/** Fehler von `ctx.api`: HTTP-Status und stabiler Code wie in der REST-API */
export interface ViewApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;
}

/**
 * Text eines Fehlers aus `ctx.api` oder einem Status-Objekt: `core.error.<code>` mit `details` als
 * Parametern; ohne Übersetzung (z. B. eigene Codes eines Addons) die Meldung, ohne Meldung der Code
 */
export function apiErrorText(t: ViewContext["t"], err: unknown): string {
  const { code, message, details } = (err ?? {}) as Partial<ViewApiError>;
  const key = `core.error.${code ?? ""}`;
  const text = code ? t(key, details as Record<string, string | number> | undefined) : key;
  return text === key ? message || code || String(err) : text;
}

/** Was die Shell einer View gibt; gleich für alle Slots */
export interface ViewContext {
  /** Das eigene Addon mit seinen Settings (ohne Secrets) */
  readonly addon: { id: string; settings: Record<string, SettingValue> };
  /** WS-Thema abonnieren; zuerst kommt der Snapshot. Liefert die Abmeldung */
  subscribe(
    topic: WsTopic,
    filter: WsFilter | undefined,
    callback: (payload: unknown) => void,
  ): () => void;
  /** `/api/v1/…` direkt, sonst eine eigene Route (`greeting` → `/api/v1/addons/<id>/routes/greeting`) */
  api<T = unknown>(path: string, init?: ViewApiInit): Promise<T>;
  /** Navigation der Shell, z. B. `/devices/<id>` oder `/a/<addon-id>` */
  navigate(path: string): void;
  /** Übersetzung; darf losgelöst weitergegeben werden (z. B. an `voltgate-form`) */
  readonly t: (key: string, params?: Record<string, string | number>) => string;
  readonly locale: () => string;
  theme(): Theme;
  /** Zeitzone der Anlage (IANA, z. B. `Europe/Berlin`) für Uhrzeiten und Tagesgrenzen */
  timezone(): string;
  /** Name des Hauses aus „Haus › Standort“, `null` ohne Namen (ab Plattform-API 1.0.0-beta.28) */
  houseName(): string | null;
  /** Sprache oder Darstellung haben sich geändert. Liefert die Abmeldung */
  onEnvChange(callback: () => void): () => void;
  /** Sitzung: Stufe, Benutzer und schaltbare Geräte (ab Plattform-API 1.0.0-beta.32) */
  session(): SessionInfo;
  /**
   * Darf die Sitzung das Gerät schalten (Modus, Befehle)? Regel `canSwitch`: Erlaubnis am Gerät und
   * Freigabe bzw. alle Rechte; unbekannte Geräte `false`
   */
  canSwitch(assetId: string): boolean;
  /** Darf die Sitzung Strategie-Ziele des Knotens setzen? Admin immer, sonst wie `canSwitch` */
  canSetTarget(nodeId: string): boolean;
}

/** Properties, die die Shell pro Slot am Element setzt */
export interface SlotProps {
  page: { ctx: ViewContext };
  /**
   * `arranging`: Die Übersicht wird gerade angeordnet, die Karte darf ihre Einstellungen anbieten.
   * `options`: gespeicherte Einstellungen der Karte für den Benutzer (`{}` = Standard)
   */
  "dashboard.card": { ctx: ViewContext; arranging: boolean; options: CardOptions };
  "consumer.actions": { ctx: ViewContext; consumer: ConsumerStatus };
  "storage.actions": { ctx: ViewContext; storage: SiteNode };
  "device.detail": { ctx: ViewContext; device: DeviceInfo };
  "settings.section": { ctx: ViewContext };
}

export type ViewProps<S extends ViewSlot> = SlotProps[S];

export type { CardOptions };

/**
 * Ereignis einer Karte im Slot `dashboard.card` mit ihren neuen Einstellungen (`bubbles` und
 * `composed`); die Übersicht speichert sie je Benutzer und setzt danach `options`
 */
export const CARD_OPTIONS_EVENT = "voltgate-card-options";

export interface CardOptionsDetail {
  options: CardOptions;
}

/** Dasselbe Ereignis am Slot-Host `<voltgate-slot>`, ergänzt um die Karte (`<addon-id>/<element>`) */
export interface CardOptionsChange extends CardOptionsDetail {
  key: string;
}

/** Strukturell gleich mit Lits `ReactiveControllerHost` (ohne Abhängigkeit von Lit) */
export interface ControllerHost {
  addController(controller: { hostConnected?(): void; hostDisconnected?(): void }): void;
  requestUpdate(): void;
}

export interface LiveOptions<T> {
  topic: WsTopic;
  filter?: WsFilter;
  /** Kontext erst beim Verbinden lesen; die Shell setzt `ctx` vor dem Einhängen */
  ctx: () => ViewContext | undefined;
  /** Ereignisse zusammenführen (z. B. Datenpunkte); ohne gilt das letzte Ereignis */
  reduce?: (previous: T | undefined, payload: unknown) => T;
}

/** Abonniert ein WS-Thema, solange der Host verbunden ist, und rendert ihn bei jedem Ereignis neu */
export class LiveController<T = unknown> {
  value: T | undefined;
  private unsubscribe: (() => void) | undefined;

  constructor(
    private readonly host: ControllerHost,
    private readonly options: LiveOptions<T>,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    const ctx = this.options.ctx();
    if (!ctx) return;
    const { topic, filter, reduce } = this.options;
    this.unsubscribe = ctx.subscribe(topic, filter, (payload) => {
      this.value = reduce ? reduce(this.value, payload) : (payload as T);
      this.host.requestUpdate();
    });
  }

  hostDisconnected(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }
}
