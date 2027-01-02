// ── access.d.ts ──
import { type AssetFn } from "./internal/asset-capability.js";
import type { NotificationKind } from "./schema/notifications.js";
/** Teil der Sitzung, den die Regel braucht (`SessionInfo`) */
export interface SwitchSession {
    scope?: "read" | "control" | "admin" | null;
    /** `"all"` = alle Geräte mit Erlaubnis, sonst die IDs der freigegebenen Geräte */
    switchable: "all" | readonly string[];
    /** Benutzer der Sitzung; `null`/fehlend bei Tokens und ohne Anmeldung */
    user?: object | null;
}
/** Teil des Geräts, den die Regel braucht (`Asset`) */
export interface SwitchAsset {
    id: string;
    function: AssetFn;
    switchable: boolean;
}
/** Darf diese Sitzung das Gerät schalten (Modus, Befehle)? Erlaubnis vor Freigabe */
export declare function canSwitch(session: SwitchSession, asset: SwitchAsset): boolean;
/**
 * Darf diese Sitzung Strategie-Ziele des Knotens setzen? Stufe `admin` immer (auch Kreise und
 * Verbraucher ohne Erlaubnis), sonst nur eine Benutzer-Sitzung an einem Gerät, das sie schalten
 * darf (Tokens `control` setzen keine Ziele)
 */
export declare function canSetTarget(session: SwitchSession, asset?: SwitchAsset): boolean;
/**
 * Darf diese Sitzung die Meldung eines Geräts einstellen? „Gestartet“ und „Fertig“ jeder angemeldete
 * Benutzer an jedem Gerät (eine Waschmaschine ohne Schalter ist nicht freigebbar), alles andere nur
 * Stufe `admin`; Tokens ohne `admin` und ohne Anmeldung nie
 */
export declare function canSetNotification(session: SwitchSession, kind: NotificationKind): boolean;
/** Lässt sich das Gerät freigeben? Verbraucher mit Schalter bzw. Wallbox und Speicher */
export declare function grantable(fn: AssetFn, provides: readonly string[]): boolean;

// ── clock.d.ts ──
/** Laufender Timer; `cancel()` ist idempotent */
export interface TimerHandle {
    cancel(): void;
}
export interface Clock {
    /** Aktuelle Zeit in ms seit Epoche (im Zeitraffer beschleunigt) */
    now(): number;
    /** Ruft `fn` nach `ms` Uhr-Zeit auf */
    setTimeout(fn: () => void, ms: number): TimerHandle;
    /** Ruft `fn` alle `ms` Uhr-Zeit auf */
    setInterval(fn: () => void, ms: number): TimerHandle;
    /** Faktor des Zeitraffers (1 = Echtzeit) */
    readonly timeScale: number;
}

// ── consumers.d.ts ──
import type { ConsumerStatus } from "./schema/control.js";
/** Geregelte Verbraucher nach Priorität, ohne nur gemessene (`meter`) */
export declare function controlledConsumers(consumers: readonly ConsumerStatus[]): ConsumerStatus[];

// ── datapoints.d.ts ──
import type { DatapointEntry } from "./schema/capabilities.js";
/**
 * Legt die Datenpunkte aus `payload` (`{datapoints: [...]}`) über die bisherigen; spätere Werte ersetzen
 * frühere desselben Geräts, derselben Capability und desselben Schlüssels. Passt als `reduce` von
 * `LiveController`. Ohne Datenpunkte in `payload` bleibt der alte Stand.
 */
export declare function mergeDatapoints(previous: readonly DatapointEntry[] | undefined, payload: unknown): DatapointEntry[];

// ── energy-ratios.d.ts ──
import type { EnergyTotals } from "./schema/history.js";
export interface EnergyRatios {
    /** Anteil 0–1 des Verbrauchs ohne Netzbezug; `null` ohne Verbrauch */
    autarky: number | null;
    /** Anteil 0–1 der PV-Energie, der nicht eingespeist wurde; `null` ohne PV */
    selfConsumption: number | null;
}
/** Autarkie: Verbrauch ohne Netzbezug; Eigenverbrauch: nicht eingespeister Teil der PV (alles in Wh) */
export declare function energyRatios(totals: Pick<EnergyTotals, "consumption" | "gridImport" | "pv" | "gridExport">): EnergyRatios;

// ── feed-in.d.ts ──
import type { FeedInRate } from "./schema/house.js";
/**
 * Satz [ct/kWh] am Tag `day` (`YYYY-MM-DD` in der Zeitzone des Hauses): der mit dem spätesten `from`
 * bis zu diesem Tag, `from: null` zählt als frühester. Ohne passenden Satz `null`. Die Reihenfolge
 * der Sätze spielt keine Rolle.
 */
export declare function feedInPriceAt(rates: readonly FeedInRate[], day: string): number | null;

// ── index.d.ts ──
export type { Clock, TimerHandle } from "./clock.js";
export type { LogFields, Logger, LogLevel, LogMethod } from "./logger.js";
export { sunTimes, type SunTimes } from "./sun.js";
export { canSetNotification, canSetTarget, canSwitch, grantable, type SwitchAsset, type SwitchSession, } from "./access.js";

// ── live-totals.d.ts ──
import type { Quality } from "./schema/capabilities.js";
import type { LiveNode } from "./schema/site.js";
export interface LiveTotal {
    value: number;
    /** Schlechteste Qualität der Teile: `error` vor `stale` vor `good` */
    quality: Quality;
}
/** Unter dieser Leistung [W] gilt ein Erzeuger ohne guten Wert als nachts abgeschaltet (0 W, `good`) */
export declare const NIGHT_PV_MAX_W = 50;
/**
 * Summe der Leistung [W] aller Knoten einer Art. `null` ohne Knoten dieser Art oder wenn einer noch
 * keinen Wert hat: Eine Teilsumme wäre falsch.
 */
export declare function liveTotal(nodes: readonly LiveNode[], type: LiveNode["type"]): LiveTotal | null;
/**
 * Verbrauch [W] als Bilanz aus Netz, PV und Batterie; ohne PV bzw. Batterie zählen sie 0. `null` ohne
 * Netzwert und wenn einem Erzeuger oder Speicher noch der Wert fehlt.
 */
export declare function liveConsumption(nodes: readonly LiveNode[]): LiveTotal | null;
/**
 * Mittlerer Ladestand [%] der Speicher, die einen melden, sonst `null`. Die Qualität folgt der Leistung
 * des Speichers; ohne Leistungswert zählt er als `error`.
 */
export declare function liveSoc(nodes: readonly LiveNode[]): LiveTotal | null;
/**
 * Hausverbrauch [W]: Bilanz ohne die Verbraucher mit gutem Wert (die übrigen stecken im Haus). `null`,
 * wenn die Bilanz fehlt oder nicht `good` ist.
 */
export declare function liveHome(nodes: readonly LiveNode[]): number | null;

// ── logger.d.ts ──
export type LogFields = Record<string, string | number | boolean | null | undefined>;
export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal";
export type LogMethod = (msg: string, fields?: LogFields) => void;
/** Methoden als Funktionswerte: sie dürfen ohne `this` weitergereicht werden */
export interface Logger {
    debug: LogMethod;
    info: LogMethod;
    warn: LogMethod;
    error: LogMethod;
    /** Logger, der `fields` jeder Zeile voranstellt, z. B. `{ addon: "tibber" }` */
    child: (fields: LogFields) => Logger;
}

// ── schema/api/addons.d.ts ──
import Type, { type Static } from "typebox";
export declare const AddonState: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
export type AddonState = Static<typeof AddonState>;
export declare const AddonStatus: Type.TObject<{
    state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
    /** Letzter Fehler (Start, Absturz, Watchdog) */
    error: Type.TUnion<[Type.TString, Type.TNull]>;
    restarts: Type.TInteger;
    nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
}>;
export type AddonStatus = Static<typeof AddonStatus>;
/** `third-party`: aus einem fremden Katalog, `local`: als ZIP hochgeladen */
export declare const AddonTier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
export type AddonTier = Static<typeof AddonTier>;
export declare const AddonSource: Type.TUnion<[Type.TLiteral<"bundled">, Type.TLiteral<"upload">, Type.TLiteral<"folder">, Type.TLiteral<"catalog">]>;
export declare const AddonInfo: Type.TObject<{
    id: Type.TString;
    version: Type.TString;
    name: Type.TString;
    description: Type.TString;
    license: Type.TString;
    categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
    tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
    source: Type.TUnion<[Type.TLiteral<"bundled">, Type.TLiteral<"upload">, Type.TLiteral<"folder">, Type.TLiteral<"catalog">]>;
    channel: Type.TUnion<[Type.TString, Type.TNull]>;
    /** Neuere kompatible Version im Kanal des Addons (aus den Katalogen), sonst `null` */
    update: Type.TUnion<[Type.TString, Type.TNull]>;
    /** Release-Hinweise zu `update` aus dem Katalog, sonst `null` */
    updateNotes: Type.TUnion<[Type.TString, Type.TNull]>;
    enabled: Type.TBoolean;
    installedAt: Type.TNumber;
    runtime: Type.TUnion<[Type.TLiteral<"worker">, Type.TLiteral<"process">, Type.TLiteral<"none">]>;
    engines: Type.TObject<{
        voltgate: Type.TString;
    }>;
    dependencies: Type.TRecord<"^.*$", Type.TString>;
    permissions: Type.TObject<{
        location: Type.TOptional<Type.TLiteral<"read">>;
        network: Type.TOptional<Type.TArray<Type.TString>>;
        history: Type.TOptional<Type.TLiteral<"write">>;
        upload: Type.TOptional<Type.TObject<{
            maxMb: Type.TInteger;
        }>>;
    }>;
    /** Aktivieren nur mit `confirm: true` (Berechtigungen `history` oder `upload`) */
    confirmRequired: Type.TBoolean;
    hasSettings: Type.TBoolean;
    /** Fester Bestandteil von voltgate (Übersicht, Verlauf): lässt sich weder deaktivieren noch entfernen */
    required: Type.TBoolean;
    /** Ids der Strategien aus dem Manifest, auch bei inaktiven Addons (Reiter „Strategien“) */
    strategies: Type.TArray<Type.TString>;
    status: Type.TObject<{
        state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
        /** Letzter Fehler (Start, Absturz, Watchdog) */
        error: Type.TUnion<[Type.TString, Type.TNull]>;
        restarts: Type.TInteger;
        nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>;
}>;
export type AddonInfo = Static<typeof AddonInfo>;
export declare const AddonList: Type.TObject<{
    addons: Type.TArray<Type.TObject<{
        id: Type.TString;
        version: Type.TString;
        name: Type.TString;
        description: Type.TString;
        license: Type.TString;
        categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
        source: Type.TUnion<[Type.TLiteral<"bundled">, Type.TLiteral<"upload">, Type.TLiteral<"folder">, Type.TLiteral<"catalog">]>;
        channel: Type.TUnion<[Type.TString, Type.TNull]>;
        /** Neuere kompatible Version im Kanal des Addons (aus den Katalogen), sonst `null` */
        update: Type.TUnion<[Type.TString, Type.TNull]>;
        /** Release-Hinweise zu `update` aus dem Katalog, sonst `null` */
        updateNotes: Type.TUnion<[Type.TString, Type.TNull]>;
        enabled: Type.TBoolean;
        installedAt: Type.TNumber;
        runtime: Type.TUnion<[Type.TLiteral<"worker">, Type.TLiteral<"process">, Type.TLiteral<"none">]>;
        engines: Type.TObject<{
            voltgate: Type.TString;
        }>;
        dependencies: Type.TRecord<"^.*$", Type.TString>;
        permissions: Type.TObject<{
            location: Type.TOptional<Type.TLiteral<"read">>;
            network: Type.TOptional<Type.TArray<Type.TString>>;
            history: Type.TOptional<Type.TLiteral<"write">>;
            upload: Type.TOptional<Type.TObject<{
                maxMb: Type.TInteger;
            }>>;
        }>;
        /** Aktivieren nur mit `confirm: true` (Berechtigungen `history` oder `upload`) */
        confirmRequired: Type.TBoolean;
        hasSettings: Type.TBoolean;
        /** Fester Bestandteil von voltgate (Übersicht, Verlauf): lässt sich weder deaktivieren noch entfernen */
        required: Type.TBoolean;
        /** Ids der Strategien aus dem Manifest, auch bei inaktiven Addons (Reiter „Strategien“) */
        strategies: Type.TArray<Type.TString>;
        status: Type.TObject<{
            state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
            /** Letzter Fehler (Start, Absturz, Watchdog) */
            error: Type.TUnion<[Type.TString, Type.TNull]>;
            restarts: Type.TInteger;
            nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>;
    }>>;
}>;
export type AddonList = Static<typeof AddonList>;
export declare const AddonParams: Type.TObject<{
    id: Type.TString;
}>;
export declare const AddonInstallResult: Type.TObject<{
    addon: Type.TObject<{
        id: Type.TString;
        version: Type.TString;
        name: Type.TString;
        description: Type.TString;
        license: Type.TString;
        categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
        source: Type.TUnion<[Type.TLiteral<"bundled">, Type.TLiteral<"upload">, Type.TLiteral<"folder">, Type.TLiteral<"catalog">]>;
        channel: Type.TUnion<[Type.TString, Type.TNull]>;
        /** Neuere kompatible Version im Kanal des Addons (aus den Katalogen), sonst `null` */
        update: Type.TUnion<[Type.TString, Type.TNull]>;
        /** Release-Hinweise zu `update` aus dem Katalog, sonst `null` */
        updateNotes: Type.TUnion<[Type.TString, Type.TNull]>;
        enabled: Type.TBoolean;
        installedAt: Type.TNumber;
        runtime: Type.TUnion<[Type.TLiteral<"worker">, Type.TLiteral<"process">, Type.TLiteral<"none">]>;
        engines: Type.TObject<{
            voltgate: Type.TString;
        }>;
        dependencies: Type.TRecord<"^.*$", Type.TString>;
        permissions: Type.TObject<{
            location: Type.TOptional<Type.TLiteral<"read">>;
            network: Type.TOptional<Type.TArray<Type.TString>>;
            history: Type.TOptional<Type.TLiteral<"write">>;
            upload: Type.TOptional<Type.TObject<{
                maxMb: Type.TInteger;
            }>>;
        }>;
        /** Aktivieren nur mit `confirm: true` (Berechtigungen `history` oder `upload`) */
        confirmRequired: Type.TBoolean;
        hasSettings: Type.TBoolean;
        /** Fester Bestandteil von voltgate (Übersicht, Verlauf): lässt sich weder deaktivieren noch entfernen */
        required: Type.TBoolean;
        /** Ids der Strategien aus dem Manifest, auch bei inaktiven Addons (Reiter „Strategien“) */
        strategies: Type.TArray<Type.TString>;
        status: Type.TObject<{
            state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
            /** Letzter Fehler (Start, Absturz, Watchdog) */
            error: Type.TUnion<[Type.TString, Type.TNull]>;
            restarts: Type.TInteger;
            nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>;
    }>;
    previousVersion: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type AddonInstallResult = Static<typeof AddonInstallResult>;
export declare const AddonEnabledBody: Type.TObject<{
    enabled: Type.TBoolean;
    confirm: Type.TOptional<Type.TBoolean>;
}>;
export type AddonEnabledBody = Static<typeof AddonEnabledBody>;
/** Secrets erscheinen nur als `{set}` */
export declare const MaskedSettingValue: Type.TUnion<[Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>, Type.TObject<{
    set: Type.TBoolean;
}>]>;
export declare const AddonSettings: Type.TObject<{
    schema: Type.TObject<{
        groups: Type.TOptional<Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
        }>>>;
        fields: Type.TArray<Type.TUnion<[Type.TObject<{
            default: Type.TOptional<Type.TString>;
            minLength: Type.TOptional<Type.TInteger>;
            maxLength: Type.TOptional<Type.TInteger>;
            pattern: Type.TOptional<Type.TString>;
            generate: Type.TOptional<Type.TObject<{
                prefix: Type.TOptional<Type.TString>;
                length: Type.TInteger;
            }>>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"string">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            unit: Type.TOptional<Type.TString>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            step: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"number">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TBoolean>;
            display: Type.TOptional<Type.TLiteral<"chip">>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"boolean">;
        }>, Type.TObject<{
            options: Type.TArray<Type.TObject<{
                value: Type.TString;
                label: Type.TString;
            }>>;
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"select">;
        }>, Type.TObject<{
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"secret">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"host">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"duration">;
        }>, Type.TObject<{
            item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
            default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            maxItems: Type.TOptional<Type.TInteger>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"list">;
        }>, Type.TObject<{
            capability: Type.TString;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"deviceRef">;
        }>, Type.TObject<{
            nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
            multiple: Type.TOptional<Type.TBoolean>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"nodeRef">;
        }>]>>;
    }>;
    values: Type.TRecord<"^.*$", Type.TUnion<[Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>, Type.TObject<{
        set: Type.TBoolean;
    }>]>>;
}>;
export type AddonSettings = Static<typeof AddonSettings>;
/** Teilmenge neuer Werte; bei Secrets heißt `{"set": true}` „unverändert“ */
export declare const AddonSettingsBody: Type.TObject<{
    values: Type.TRecord<"^.*$", Type.TUnknown>;
}>;
export type AddonSettingsBody = Static<typeof AddonSettingsBody>;
export declare const UploadQuery: Type.TObject<{
    name: Type.TOptional<Type.TString>;
}>;
export declare const UploadResult: Type.TObject<{
    name: Type.TString;
    size: Type.TInteger;
}>;
export type UploadResult = Static<typeof UploadResult>;
/** Statuseintrag im WS-Thema `addons` */
export declare const AddonStatusEntry: Type.TObject<{
    id: Type.TString;
    enabled: Type.TBoolean;
    status: Type.TObject<{
        state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
        /** Letzter Fehler (Start, Absturz, Watchdog) */
        error: Type.TUnion<[Type.TString, Type.TNull]>;
        restarts: Type.TInteger;
        nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>;
}>;
export type AddonStatusEntry = Static<typeof AddonStatusEntry>;
export declare const AddonStatusList: Type.TObject<{
    addons: Type.TArray<Type.TObject<{
        id: Type.TString;
        enabled: Type.TBoolean;
        status: Type.TObject<{
            state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
            /** Letzter Fehler (Start, Absturz, Watchdog) */
            error: Type.TUnion<[Type.TString, Type.TNull]>;
            restarts: Type.TInteger;
            nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>;
    }>>;
}>;
export type AddonStatusList = Static<typeof AddonStatusList>;

// ── schema/api/auth.d.ts ──
import Type, { type Static } from "typebox";
import { MIN_PASSWORD_LENGTH } from "../../internal/project.js";
/** Berechtigungsstufen; `admin` umfasst `control`, `control` umfasst `read` */
export declare const Scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
export type Scope = Static<typeof Scope>;
export { MIN_PASSWORD_LENGTH };
/** Rolle eines Benutzers: Admins verwalten alles, User lesen und schalten freigegebene Geräte */
export declare const UserRole: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
export type UserRole = Static<typeof UserRole>;
/** Anmeldename beim Anlegen; gespeichert und verglichen in Kleinbuchstaben */
export declare const Login: Type.TString;
export type Login = Static<typeof Login>;
/** Anzeigename eines Benutzers */
export declare const UserName: Type.TString;
export declare const SetupBody: Type.TObject<{
    name: Type.TString;
    login: Type.TString;
    password: Type.TString;
}>;
export type SetupBody = Static<typeof SetupBody>;
/** `login` ohne Muster: ein falsch geschriebener Name ergibt 401 wie ein falsches Passwort */
export declare const LoginBody: Type.TObject<{
    login: Type.TString;
    password: Type.TString;
}>;
export type LoginBody = Static<typeof LoginBody>;
export declare const PasswordChangeBody: Type.TObject<{
    current: Type.TOptional<Type.TString>;
    password: Type.TString;
}>;
export type PasswordChangeBody = Static<typeof PasswordChangeBody>;
export declare const TokenCreateBody: Type.TObject<{
    name: Type.TString;
    scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
}>;
export type TokenCreateBody = Static<typeof TokenCreateBody>;
export declare const TokenInfo: Type.TObject<{
    id: Type.TInteger;
    name: Type.TString;
    scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
    created: Type.TInteger;
    lastUsed: Type.TUnion<[Type.TInteger, Type.TNull]>;
    createdBy: Type.TUnion<[Type.TObject<{
        id: Type.TInteger;
        name: Type.TString;
    }>, Type.TNull]>;
}>;
export type TokenInfo = Static<typeof TokenInfo>;
export declare const TokenList: Type.TObject<{
    tokens: Type.TArray<Type.TObject<{
        id: Type.TInteger;
        name: Type.TString;
        scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
        created: Type.TInteger;
        lastUsed: Type.TUnion<[Type.TInteger, Type.TNull]>;
        createdBy: Type.TUnion<[Type.TObject<{
            id: Type.TInteger;
            name: Type.TString;
        }>, Type.TNull]>;
    }>>;
}>;
export type TokenList = Static<typeof TokenList>;
/** Neu angelegtes Token; `token` wird nur dieses eine Mal geliefert */
export declare const TokenCreated: Type.TObject<{
    token: Type.TString;
    info: Type.TObject<{
        id: Type.TInteger;
        name: Type.TString;
        scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
        created: Type.TInteger;
        lastUsed: Type.TUnion<[Type.TInteger, Type.TNull]>;
        createdBy: Type.TUnion<[Type.TObject<{
            id: Type.TInteger;
            name: Type.TString;
        }>, Type.TNull]>;
    }>;
}>;
export type TokenCreated = Static<typeof TokenCreated>;
export declare const TokenParams: Type.TObject<{
    id: Type.TInteger;
}>;
export type TokenParams = Static<typeof TokenParams>;
export declare const LoginSessionDevice: Type.TUnion<[Type.TLiteral<"phone">, Type.TLiteral<"tablet">, Type.TLiteral<"mac">, Type.TLiteral<"windows">, Type.TLiteral<"linux">, Type.TLiteral<"other">]>;
export type LoginSessionDevice = Static<typeof LoginSessionDevice>;
export declare const LoginSessionBrowser: Type.TUnion<[Type.TLiteral<"safari">, Type.TLiteral<"chrome">, Type.TLiteral<"firefox">, Type.TLiteral<"edge">, Type.TLiteral<"other">]>;
export type LoginSessionBrowser = Static<typeof LoginSessionBrowser>;
/** Eine Anmeldung des Benutzers; den rohen User-Agent speichert voltgate nicht */
export declare const LoginSessionEntry: Type.TObject<{
    id: Type.TString;
    device: Type.TUnion<[Type.TUnion<[Type.TLiteral<"phone">, Type.TLiteral<"tablet">, Type.TLiteral<"mac">, Type.TLiteral<"windows">, Type.TLiteral<"linux">, Type.TLiteral<"other">]>, Type.TNull]>;
    browser: Type.TUnion<[Type.TUnion<[Type.TLiteral<"safari">, Type.TLiteral<"chrome">, Type.TLiteral<"firefox">, Type.TLiteral<"edge">, Type.TLiteral<"other">]>, Type.TNull]>;
    created: Type.TInteger;
    lastSeen: Type.TUnion<[Type.TInteger, Type.TNull]>;
    current: Type.TBoolean;
}>;
export type LoginSessionEntry = Static<typeof LoginSessionEntry>;
export declare const LoginSessionList: Type.TObject<{
    sessions: Type.TArray<Type.TObject<{
        id: Type.TString;
        device: Type.TUnion<[Type.TUnion<[Type.TLiteral<"phone">, Type.TLiteral<"tablet">, Type.TLiteral<"mac">, Type.TLiteral<"windows">, Type.TLiteral<"linux">, Type.TLiteral<"other">]>, Type.TNull]>;
        browser: Type.TUnion<[Type.TUnion<[Type.TLiteral<"safari">, Type.TLiteral<"chrome">, Type.TLiteral<"firefox">, Type.TLiteral<"edge">, Type.TLiteral<"other">]>, Type.TNull]>;
        created: Type.TInteger;
        lastSeen: Type.TUnion<[Type.TInteger, Type.TNull]>;
        current: Type.TBoolean;
    }>>;
}>;
export type LoginSessionList = Static<typeof LoginSessionList>;
export declare const LoginSessionParams: Type.TObject<{
    id: Type.TString;
}>;
export type LoginSessionParams = Static<typeof LoginSessionParams>;
export declare const LoginSessionDeleteQuery: Type.TObject<{
    others: Type.TLiteral<true>;
}>;
export type LoginSessionDeleteQuery = Static<typeof LoginSessionDeleteQuery>;
/** Hostname ohne Schema, Port und Punkt am Ende */
export declare const HOST_NAME_PATTERN = "^[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*$";
export declare const HOST_NAME_MAX = 253;
export declare const HostName: Type.TString;
export declare const SecuritySettings: Type.TObject<{
    publicRead: Type.TBoolean;
    allowedHosts: Type.TArray<Type.TString>;
    configHosts: Type.TArray<Type.TString>;
}>;
export type SecuritySettings = Static<typeof SecuritySettings>;
/** Fehlende Felder bleiben unverändert */
export declare const SecuritySettingsBody: Type.TObject<{
    publicRead: Type.TOptional<Type.TBoolean>;
    allowedHosts: Type.TOptional<Type.TArray<Type.TString>>;
}>;
export type SecuritySettingsBody = Static<typeof SecuritySettingsBody>;

// ── schema/api/common.d.ts ──
import Type, { type Static } from "typebox";
/** Fehlerantwort aller Routen */
export declare const ErrorResponse: Type.TObject<{
    code: Type.TString;
    message: Type.TString;
    details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
}>;
export type ErrorResponse = Static<typeof ErrorResponse>;
/** Antwort ohne Inhalt */
export declare const OkResponse: Type.TObject<{
    ok: Type.TLiteral<true>;
}>;
export type OkResponse = Static<typeof OkResponse>;

// ── schema/api/dashboard.d.ts ──
import Type, { type Static } from "typebox";
/** Einstellungen einer Dashboard-Karte, z. B. `{days: 2}`; die Schlüssel legt die Karte selbst fest */
export declare const CardOptions: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
export type CardOptions = Static<typeof CardOptions>;
export declare const DashboardLayout: Type.TObject<{
    kpis: Type.TArray<Type.TString>;
    main: Type.TArray<Type.TString>;
    cards: Type.TArray<Type.TString>;
    devices: Type.TArray<Type.TString>;
    cardOptions: Type.TRecord<"^.*$", Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
}>;
export type DashboardLayout = Static<typeof DashboardLayout>;
/** Nur die angegebenen Felder ändern sich (Shell und Übersicht speichern getrennt) */
export declare const DashboardLayoutPatch: Type.TObject<{
    kpis: Type.TOptional<Type.TArray<Type.TString>>;
    main: Type.TOptional<Type.TArray<Type.TString>>;
    cards: Type.TOptional<Type.TArray<Type.TString>>;
    devices: Type.TOptional<Type.TArray<Type.TString>>;
    cardOptions: Type.TOptional<Type.TRecord<"^.*$", Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>>;
}>;
export type DashboardLayoutPatch = Static<typeof DashboardLayoutPatch>;

// ── schema/api/devices.d.ts ──
import Type, { type Static } from "typebox";
/** Kennung eines Geräts: Kleinbuchstaben, Ziffern und `-`, aus dem Namen erzeugt */
export declare const DEVICE_ID_PATTERN = "^[a-z0-9][a-z0-9-]{0,62}$";
export declare const DeviceId: Type.TString;
export declare const CapabilityList: Type.TObject<{
    capabilities: Type.TArray<Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        datapoints: Type.TArray<Type.TObject<{
            key: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
            label: Type.TString;
            unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
            optional: Type.TOptional<Type.TBoolean>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            values: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            item: Type.TOptional<Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">]>>;
            slotKey: Type.TOptional<Type.TString>;
        }>>;
        commands: Type.TOptional<Type.TArray<Type.TObject<{
            name: Type.TString;
            label: Type.TString;
            args: Type.TArray<Type.TObject<{
                key: Type.TString;
                type: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
                label: Type.TString;
                unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
                optional: Type.TOptional<Type.TBoolean>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                values: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                item: Type.TOptional<Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">]>>;
                slotKey: Type.TOptional<Type.TString>;
            }>>;
            confirms: Type.TOptional<Type.TRecord<"^.*$", Type.TString>>;
        }>>>;
    }>>;
}>;
export type CapabilityList = Static<typeof CapabilityList>;
export declare const DeviceTypeInfo: Type.TObject<{
    addon: Type.TString;
    type: Type.TString;
    name: Type.TString;
    description: Type.TOptional<Type.TString>;
    recommended: Type.TOptional<Type.TBoolean>;
    provides: Type.TArray<Type.TString>;
    config: Type.TObject<{
        groups: Type.TOptional<Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
        }>>>;
        fields: Type.TArray<Type.TUnion<[Type.TObject<{
            default: Type.TOptional<Type.TString>;
            minLength: Type.TOptional<Type.TInteger>;
            maxLength: Type.TOptional<Type.TInteger>;
            pattern: Type.TOptional<Type.TString>;
            generate: Type.TOptional<Type.TObject<{
                prefix: Type.TOptional<Type.TString>;
                length: Type.TInteger;
            }>>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"string">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            unit: Type.TOptional<Type.TString>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            step: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"number">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TBoolean>;
            display: Type.TOptional<Type.TLiteral<"chip">>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"boolean">;
        }>, Type.TObject<{
            options: Type.TArray<Type.TObject<{
                value: Type.TString;
                label: Type.TString;
            }>>;
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"select">;
        }>, Type.TObject<{
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"secret">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"host">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"duration">;
        }>, Type.TObject<{
            item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
            default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            maxItems: Type.TOptional<Type.TInteger>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"list">;
        }>, Type.TObject<{
            capability: Type.TString;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"deviceRef">;
        }>, Type.TObject<{
            nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
            multiple: Type.TOptional<Type.TBoolean>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"nodeRef">;
        }>]>>;
    }>;
    /** Geräte, die das Formular „Einordnen“ vorschlägt (`devices[].assets` des Manifests) */
    assets: Type.TOptional<Type.TArray<Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"grid">]>>>;
    /** Das Addon wird beim Anlegen des ersten Geräts aktiviert */
    addonEnabled: Type.TBoolean;
}>;
export type DeviceTypeInfo = Static<typeof DeviceTypeInfo>;
export declare const DeviceTypeList: Type.TObject<{
    types: Type.TArray<Type.TObject<{
        addon: Type.TString;
        type: Type.TString;
        name: Type.TString;
        description: Type.TOptional<Type.TString>;
        recommended: Type.TOptional<Type.TBoolean>;
        provides: Type.TArray<Type.TString>;
        config: Type.TObject<{
            groups: Type.TOptional<Type.TArray<Type.TObject<{
                id: Type.TString;
                label: Type.TString;
            }>>>;
            fields: Type.TArray<Type.TUnion<[Type.TObject<{
                default: Type.TOptional<Type.TString>;
                minLength: Type.TOptional<Type.TInteger>;
                maxLength: Type.TOptional<Type.TInteger>;
                pattern: Type.TOptional<Type.TString>;
                generate: Type.TOptional<Type.TObject<{
                    prefix: Type.TOptional<Type.TString>;
                    length: Type.TInteger;
                }>>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"string">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                unit: Type.TOptional<Type.TString>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                step: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"number">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TBoolean>;
                display: Type.TOptional<Type.TLiteral<"chip">>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"boolean">;
            }>, Type.TObject<{
                options: Type.TArray<Type.TObject<{
                    value: Type.TString;
                    label: Type.TString;
                }>>;
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"select">;
            }>, Type.TObject<{
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"secret">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"host">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"duration">;
            }>, Type.TObject<{
                item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                maxItems: Type.TOptional<Type.TInteger>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"list">;
            }>, Type.TObject<{
                capability: Type.TString;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"deviceRef">;
            }>, Type.TObject<{
                nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                multiple: Type.TOptional<Type.TBoolean>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"nodeRef">;
            }>]>>;
        }>;
        /** Geräte, die das Formular „Einordnen“ vorschlägt (`devices[].assets` des Manifests) */
        assets: Type.TOptional<Type.TArray<Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"grid">]>>>;
        /** Das Addon wird beim Anlegen des ersten Geräts aktiviert */
        addonEnabled: Type.TBoolean;
    }>>;
}>;
export type DeviceTypeList = Static<typeof DeviceTypeList>;
/** `ok`/`error` meldet das Gerät; `disabled` (Gerät aus), `offline` (Addon läuft nicht) */
export declare const DeviceState: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"error">, Type.TLiteral<"disabled">, Type.TLiteral<"offline">]>;
export type DeviceState = Static<typeof DeviceState>;
export declare const DeviceStatus: Type.TObject<{
    state: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"error">, Type.TLiteral<"disabled">, Type.TLiteral<"offline">]>;
    message: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type DeviceStatus = Static<typeof DeviceStatus>;
/** Capabilities, die der Verbindungstest erkannt hat; Teilmenge der `provides` des Typs */
export declare const DetectedProvides: Type.TArray<Type.TString>;
/** Modell im Klartext, wie es das Gerät meldet (z. B. „Shelly Plus Plug S“) */
export declare const DeviceModel: Type.TString;
/**
 * Feste Kennung des Geräts (normalisierte MAC oder Seriennummer, nie Name oder IP). Der Core
 * vergleicht sie mit der gespeicherten und schaltet bei einer Abweichung nicht (→ ADR-009)
 */
export declare const DeviceIdentityValue: Type.TString;
export declare const DeviceIdentity: Type.TObject<{
    value: Type.TString;
    /** Aus einem Verbindungstest übernommen (sonst vorläufig, erste Meldung des Geräts) */
    confirmed: Type.TBoolean;
    /** Abweichende Kennung, die das Gerät gerade meldet; `null` ohne Abweichung */
    mismatch: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type DeviceIdentity = Static<typeof DeviceIdentity>;
export declare const DeviceInfo: Type.TObject<{
    id: Type.TString;
    addon: Type.TString;
    type: Type.TString;
    name: Type.TString;
    enabled: Type.TBoolean;
    created: Type.TNumber;
    /** Wirksame Capabilities: erkannt beim Test ∩ Typ, ohne Erkennung die des Typs */
    provides: Type.TArray<Type.TString>;
    /** Modell aus dem letzten Test, `null` = unbekannt */
    model: Type.TUnion<[Type.TString, Type.TNull]>;
    /** Gespeicherte Kennung, `null` = noch keine */
    identity: Type.TUnion<[Type.TObject<{
        value: Type.TString;
        /** Aus einem Verbindungstest übernommen (sonst vorläufig, erste Meldung des Geräts) */
        confirmed: Type.TBoolean;
        /** Abweichende Kennung, die das Gerät gerade meldet; `null` ohne Abweichung */
        mismatch: Type.TUnion<[Type.TString, Type.TNull]>;
    }>, Type.TNull]>;
    status: Type.TObject<{
        state: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"error">, Type.TLiteral<"disabled">, Type.TLiteral<"offline">]>;
        message: Type.TUnion<[Type.TString, Type.TNull]>;
    }>;
}>;
export type DeviceInfo = Static<typeof DeviceInfo>;
export declare const DeviceList: Type.TObject<{
    devices: Type.TArray<Type.TObject<{
        id: Type.TString;
        addon: Type.TString;
        type: Type.TString;
        name: Type.TString;
        enabled: Type.TBoolean;
        created: Type.TNumber;
        /** Wirksame Capabilities: erkannt beim Test ∩ Typ, ohne Erkennung die des Typs */
        provides: Type.TArray<Type.TString>;
        /** Modell aus dem letzten Test, `null` = unbekannt */
        model: Type.TUnion<[Type.TString, Type.TNull]>;
        /** Gespeicherte Kennung, `null` = noch keine */
        identity: Type.TUnion<[Type.TObject<{
            value: Type.TString;
            /** Aus einem Verbindungstest übernommen (sonst vorläufig, erste Meldung des Geräts) */
            confirmed: Type.TBoolean;
            /** Abweichende Kennung, die das Gerät gerade meldet; `null` ohne Abweichung */
            mismatch: Type.TUnion<[Type.TString, Type.TNull]>;
        }>, Type.TNull]>;
        status: Type.TObject<{
            state: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"error">, Type.TLiteral<"disabled">, Type.TLiteral<"offline">]>;
            message: Type.TUnion<[Type.TString, Type.TNull]>;
        }>;
    }>>;
}>;
export type DeviceList = Static<typeof DeviceList>;
export declare const DeviceDetail: Type.TObject<{
    device: Type.TObject<{
        id: Type.TString;
        addon: Type.TString;
        type: Type.TString;
        name: Type.TString;
        enabled: Type.TBoolean;
        created: Type.TNumber;
        /** Wirksame Capabilities: erkannt beim Test ∩ Typ, ohne Erkennung die des Typs */
        provides: Type.TArray<Type.TString>;
        /** Modell aus dem letzten Test, `null` = unbekannt */
        model: Type.TUnion<[Type.TString, Type.TNull]>;
        /** Gespeicherte Kennung, `null` = noch keine */
        identity: Type.TUnion<[Type.TObject<{
            value: Type.TString;
            /** Aus einem Verbindungstest übernommen (sonst vorläufig, erste Meldung des Geräts) */
            confirmed: Type.TBoolean;
            /** Abweichende Kennung, die das Gerät gerade meldet; `null` ohne Abweichung */
            mismatch: Type.TUnion<[Type.TString, Type.TNull]>;
        }>, Type.TNull]>;
        status: Type.TObject<{
            state: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"error">, Type.TLiteral<"disabled">, Type.TLiteral<"offline">]>;
            message: Type.TUnion<[Type.TString, Type.TNull]>;
        }>;
    }>;
    datapoints: Type.TArray<Type.TObject<{
        device: Type.TString;
        capability: Type.TString;
        key: Type.TString;
        value: Type.TUnknown;
        unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
        ts: Type.TNumber;
        quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
    }>>;
}>;
export type DeviceDetail = Static<typeof DeviceDetail>;
export declare const DeviceCreateBody: Type.TObject<{
    addon: Type.TString;
    type: Type.TString;
    name: Type.TString;
    config: Type.TRecord<"^.*$", Type.TUnknown>;
    enabled: Type.TOptional<Type.TBoolean>;
    /** Aus dem erfolgreichen Test; ohne gelten die `provides` des Typs */
    provides: Type.TOptional<Type.TArray<Type.TString>>;
    model: Type.TOptional<Type.TString>;
    /** Aus dem erfolgreichen Test; gilt als bestätigt */
    identity: Type.TOptional<Type.TString>;
}>;
export type DeviceCreateBody = Static<typeof DeviceCreateBody>;
/**
 * Teilmenge; bei Secrets in `config` heißt `{"set": true}` „unverändert“. `provides`, `model` und
 * `identity` nur nach einem erfolgreichen neuen Test; fällt dabei das Schalten weg, entzieht der Core
 * die Erlaubnis, passt eine Funktion nicht mehr, kommt 409 `capability-missing`. Ändert sich `config`
 * ohne `identity`, löscht der Core die gespeicherte Kennung
 */
export declare const DeviceUpdateBody: Type.TObject<{
    name: Type.TOptional<Type.TString>;
    enabled: Type.TOptional<Type.TBoolean>;
    config: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    provides: Type.TOptional<Type.TArray<Type.TString>>;
    model: Type.TOptional<Type.TString>;
    identity: Type.TOptional<Type.TString>;
}>;
export type DeviceUpdateBody = Static<typeof DeviceUpdateBody>;
export declare const DeviceConfig: Type.TObject<{
    schema: Type.TObject<{
        groups: Type.TOptional<Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
        }>>>;
        fields: Type.TArray<Type.TUnion<[Type.TObject<{
            default: Type.TOptional<Type.TString>;
            minLength: Type.TOptional<Type.TInteger>;
            maxLength: Type.TOptional<Type.TInteger>;
            pattern: Type.TOptional<Type.TString>;
            generate: Type.TOptional<Type.TObject<{
                prefix: Type.TOptional<Type.TString>;
                length: Type.TInteger;
            }>>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"string">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            unit: Type.TOptional<Type.TString>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            step: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"number">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TBoolean>;
            display: Type.TOptional<Type.TLiteral<"chip">>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"boolean">;
        }>, Type.TObject<{
            options: Type.TArray<Type.TObject<{
                value: Type.TString;
                label: Type.TString;
            }>>;
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"select">;
        }>, Type.TObject<{
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"secret">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"host">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"duration">;
        }>, Type.TObject<{
            item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
            default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            maxItems: Type.TOptional<Type.TInteger>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"list">;
        }>, Type.TObject<{
            capability: Type.TString;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"deviceRef">;
        }>, Type.TObject<{
            nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
            multiple: Type.TOptional<Type.TBoolean>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"nodeRef">;
        }>]>>;
    }>;
    values: Type.TRecord<"^.*$", Type.TUnion<[Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>, Type.TObject<{
        set: Type.TBoolean;
    }>]>>;
}>;
export type DeviceConfig = Static<typeof DeviceConfig>;
/** Config prüfen, ohne zu speichern; mit `device` gelten unveränderte Secrets des Geräts */
export declare const DeviceTestBody: Type.TObject<{
    addon: Type.TString;
    type: Type.TString;
    config: Type.TRecord<"^.*$", Type.TUnknown>;
    device: Type.TOptional<Type.TString>;
}>;
export type DeviceTestBody = Static<typeof DeviceTestBody>;
export declare const TestMessage: Type.TObject<{
    key: Type.TString;
    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>>;
}>;
export declare const DeviceTestResult: Type.TObject<{
    ok: Type.TBoolean;
    message: Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>>;
    }>;
    details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    /** Was das Gerät kann (⊆ `provides` des Typs); ohne gelten die des Typs */
    provides: Type.TOptional<Type.TArray<Type.TString>>;
    model: Type.TOptional<Type.TString>;
    identity: Type.TOptional<Type.TString>;
}>;
export type DeviceTestResult = Static<typeof DeviceTestResult>;
export declare const DeviceParams: Type.TObject<{
    id: Type.TString;
}>;
export declare const CommandBody: Type.TObject<{
    capability: Type.TString;
    name: Type.TString;
    args: Type.TRecord<"^.*$", Type.TUnknown>;
}>;
export type CommandBody = Static<typeof CommandBody>;
/** Bestätigt heißt: das Gerät hat den verlangten Zustand gemeldet (nach `ms`) */
export declare const CommandResult: Type.TObject<{
    confirmed: Type.TLiteral<true>;
    ms: Type.TNumber;
}>;
export type CommandResult = Static<typeof CommandResult>;
export declare const DatapointList: Type.TObject<{
    datapoints: Type.TArray<Type.TObject<{
        device: Type.TString;
        capability: Type.TString;
        key: Type.TString;
        value: Type.TUnknown;
        unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
        ts: Type.TNumber;
        quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
    }>>;
}>;
export type DatapointList = Static<typeof DatapointList>;
/** Config eines Geräts, wie sie der Worker erhält (Secrets offen) */
export declare const DeviceConfigure: Type.TObject<{
    id: Type.TString;
    type: Type.TString;
    config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
    /** Wirksame Capabilities der Verbindung (`ctx.provides`) */
    provides: Type.TArray<Type.TString>;
}>;

// ── schema/api/favorites.d.ts ──
import Type, { type Static } from "typebox";
export declare const FavoriteList: Type.TObject<{
    assets: Type.TArray<Type.TString>;
    owner: Type.TUnion<[Type.TLiteral<"session">, Type.TLiteral<"admin">, Type.TNull]>;
}>;
export type FavoriteList = Static<typeof FavoriteList>;
export declare const FavoriteParams: Type.TObject<{
    assetId: Type.TString;
}>;
export type FavoriteParams = Static<typeof FavoriteParams>;

// ── schema/api/marketplace.d.ts ──
import Type, { type Static } from "typebox";
export declare const CatalogTier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"third-party">]>;
export type CatalogTier = Static<typeof CatalogTier>;
/** `ok`: Index geladen und Signatur gültig, `error`: abgelehnt bzw. nicht erreichbar */
export declare const CatalogState: Type.TUnion<[Type.TLiteral<"unknown">, Type.TLiteral<"ok">, Type.TLiteral<"error">]>;
export type CatalogState = Static<typeof CatalogState>;
export declare const CatalogInfo: Type.TObject<{
    id: Type.TString;
    url: Type.TString;
    tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"third-party">]>;
    /** Key-ID des Public Keys (Hex), `null` ohne Key */
    keyId: Type.TUnion<[Type.TString, Type.TNull]>;
    state: Type.TUnion<[Type.TLiteral<"unknown">, Type.TLiteral<"ok">, Type.TLiteral<"error">]>;
    /** Grund für `error`, z. B. `catalog-invalid` oder `download-failed` */
    error: Type.TUnion<[Type.TObject<{
        code: Type.TString;
        message: Type.TString;
        details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    }>, Type.TNull]>;
    fetchedAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
    entries: Type.TInteger;
}>;
export type CatalogInfo = Static<typeof CatalogInfo>;
export declare const CatalogList: Type.TObject<{
    catalogs: Type.TArray<Type.TObject<{
        id: Type.TString;
        url: Type.TString;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"third-party">]>;
        /** Key-ID des Public Keys (Hex), `null` ohne Key */
        keyId: Type.TUnion<[Type.TString, Type.TNull]>;
        state: Type.TUnion<[Type.TLiteral<"unknown">, Type.TLiteral<"ok">, Type.TLiteral<"error">]>;
        /** Grund für `error`, z. B. `catalog-invalid` oder `download-failed` */
        error: Type.TUnion<[Type.TObject<{
            code: Type.TString;
            message: Type.TString;
            details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
        }>, Type.TNull]>;
        fetchedAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
        entries: Type.TInteger;
    }>>;
}>;
export type CatalogList = Static<typeof CatalogList>;
/** Fremder Katalog: URL des Index und minisign-Public-Key; `confirm` nach dem Hinweis „von Dritten“ */
export declare const CatalogAddBody: Type.TObject<{
    url: Type.TString;
    publicKey: Type.TString;
    confirm: Type.TOptional<Type.TBoolean>;
}>;
export type CatalogAddBody = Static<typeof CatalogAddBody>;
export declare const CatalogParams: Type.TObject<{
    id: Type.TString;
}>;
export declare const MarketplaceStatus: Type.TUnion<[Type.TLiteral<"available">, Type.TLiteral<"update">, Type.TLiteral<"installed">, Type.TLiteral<"newer-installed">, Type.TLiteral<"incompatible">]>;
export type MarketplaceStatus = Static<typeof MarketplaceStatus>;
export declare const MarketplaceQuery: Type.TObject<{
    q: Type.TOptional<Type.TString>;
    category: Type.TOptional<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
    channel: Type.TOptional<Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>>;
}>;
export type MarketplaceQuery = Static<typeof MarketplaceQuery>;
export declare const MarketplaceEntry: Type.TObject<{
    id: Type.TString;
    catalog: Type.TString;
    tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
    channel: Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>;
    version: Type.TString;
    name: Type.TString;
    description: Type.TString;
    texts: Type.TRecord<"^.*$", Type.TObject<{
        name: Type.TString;
        description: Type.TString;
        devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
            name: Type.TString;
            description: Type.TOptional<Type.TString>;
        }>>>;
    }>>;
    categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
    dependencies: Type.TRecord<"^.*$", Type.TString>;
    permissions: Type.TObject<{
        location: Type.TOptional<Type.TLiteral<"read">>;
        network: Type.TOptional<Type.TArray<Type.TString>>;
        history: Type.TOptional<Type.TLiteral<"write">>;
        upload: Type.TOptional<Type.TObject<{
            maxMb: Type.TInteger;
        }>>;
    }>;
    engines: Type.TObject<{
        voltgate: Type.TString;
    }>;
    homepage: Type.TString;
    license: Type.TString;
    status: Type.TUnion<[Type.TLiteral<"available">, Type.TLiteral<"update">, Type.TLiteral<"installed">, Type.TLiteral<"newer-installed">, Type.TLiteral<"incompatible">]>;
    /** Grund für `incompatible`, z. B. `engines.voltgate ^0.9` */
    reason: Type.TUnion<[Type.TString, Type.TNull]>;
    installedVersion: Type.TUnion<[Type.TString, Type.TNull]>;
    /** Höchstens 30 Tage im Katalog (`added` des Eintrags) */
    isNew: Type.TBoolean;
}>;
export type MarketplaceEntry = Static<typeof MarketplaceEntry>;
export declare const MarketplaceList: Type.TObject<{
    entries: Type.TArray<Type.TObject<{
        id: Type.TString;
        catalog: Type.TString;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
        channel: Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>;
        version: Type.TString;
        name: Type.TString;
        description: Type.TString;
        texts: Type.TRecord<"^.*$", Type.TObject<{
            name: Type.TString;
            description: Type.TString;
            devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                name: Type.TString;
                description: Type.TOptional<Type.TString>;
            }>>>;
        }>>;
        categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
        dependencies: Type.TRecord<"^.*$", Type.TString>;
        permissions: Type.TObject<{
            location: Type.TOptional<Type.TLiteral<"read">>;
            network: Type.TOptional<Type.TArray<Type.TString>>;
            history: Type.TOptional<Type.TLiteral<"write">>;
            upload: Type.TOptional<Type.TObject<{
                maxMb: Type.TInteger;
            }>>;
        }>;
        engines: Type.TObject<{
            voltgate: Type.TString;
        }>;
        homepage: Type.TString;
        license: Type.TString;
        status: Type.TUnion<[Type.TLiteral<"available">, Type.TLiteral<"update">, Type.TLiteral<"installed">, Type.TLiteral<"newer-installed">, Type.TLiteral<"incompatible">]>;
        /** Grund für `incompatible`, z. B. `engines.voltgate ^0.9` */
        reason: Type.TUnion<[Type.TString, Type.TNull]>;
        installedVersion: Type.TUnion<[Type.TString, Type.TNull]>;
        /** Höchstens 30 Tage im Katalog (`added` des Eintrags) */
        isNew: Type.TBoolean;
    }>>;
}>;
export type MarketplaceList = Static<typeof MarketplaceList>;
/**
 * Gerätetyp eines nicht installierten, kompatiblen Addons aus einem Katalog (Kanal `stable`) für den
 * Dialog „Gerät hinzufügen“; `texts` sind die Texte des Addons samt `devices`
 */
export declare const MarketplaceDeviceType: Type.TObject<{
    addon: Type.TString;
    type: Type.TString;
    name: Type.TString;
    description: Type.TOptional<Type.TString>;
    recommended: Type.TOptional<Type.TBoolean>;
    provides: Type.TArray<Type.TString>;
    catalog: Type.TString;
    tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
    channel: Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>;
    version: Type.TString;
    texts: Type.TRecord<"^.*$", Type.TObject<{
        name: Type.TString;
        description: Type.TString;
        devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
            name: Type.TString;
            description: Type.TOptional<Type.TString>;
        }>>>;
    }>>;
}>;
export type MarketplaceDeviceType = Static<typeof MarketplaceDeviceType>;
/** Fehler eines eingerichteten Katalogs (Katalog ohne Public Key gilt als nicht eingerichtet) */
export declare const MarketplaceCatalogError: Type.TObject<{
    catalog: Type.TString;
    error: Type.TObject<{
        code: Type.TString;
        message: Type.TString;
        details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    }>;
}>;
export type MarketplaceCatalogError = Static<typeof MarketplaceCatalogError>;
export declare const MarketplaceDeviceTypeList: Type.TObject<{
    types: Type.TArray<Type.TObject<{
        addon: Type.TString;
        type: Type.TString;
        name: Type.TString;
        description: Type.TOptional<Type.TString>;
        recommended: Type.TOptional<Type.TBoolean>;
        provides: Type.TArray<Type.TString>;
        catalog: Type.TString;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
        channel: Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>;
        version: Type.TString;
        texts: Type.TRecord<"^.*$", Type.TObject<{
            name: Type.TString;
            description: Type.TString;
            devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                name: Type.TString;
                description: Type.TOptional<Type.TString>;
            }>>>;
        }>>;
    }>>;
    errors: Type.TArray<Type.TObject<{
        catalog: Type.TString;
        error: Type.TObject<{
            code: Type.TString;
            message: Type.TString;
            details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
        }>;
    }>>;
}>;
export type MarketplaceDeviceTypeList = Static<typeof MarketplaceDeviceTypeList>;
/** Gewünschtes Addon; der Kanal gilt nur für dieses, Abhängigkeiten in ihrem eigenen Kanal */
export declare const MarketplacePlanBody: Type.TObject<{
    id: Type.TString;
    channel: Type.TOptional<Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>>;
}>;
export type MarketplacePlanBody = Static<typeof MarketplacePlanBody>;
/** Installation nach Plan; `confirm` bestätigt Berechtigungen und Herkunft */
export declare const MarketplaceInstallBody: Type.TObject<{
    id: Type.TString;
    channel: Type.TOptional<Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>>;
    confirm: Type.TOptional<Type.TBoolean>;
}>;
export type MarketplaceInstallBody = Static<typeof MarketplaceInstallBody>;
export declare const PlanStep: Type.TObject<{
    id: Type.TString;
    version: Type.TString;
    previousVersion: Type.TUnion<[Type.TString, Type.TNull]>;
    /** `enable`: passende Abhängigkeit ist installiert, aber inaktiv */
    action: Type.TUnion<[Type.TLiteral<"install">, Type.TLiteral<"update">, Type.TLiteral<"enable">]>;
    channel: Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>;
    catalog: Type.TString;
    tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
    permissions: Type.TObject<{
        location: Type.TOptional<Type.TLiteral<"read">>;
        network: Type.TOptional<Type.TArray<Type.TString>>;
        history: Type.TOptional<Type.TLiteral<"write">>;
        upload: Type.TOptional<Type.TObject<{
            maxMb: Type.TInteger;
        }>>;
    }>;
    /** Von dieser Abhängigkeit gebraucht (`null` beim gewünschten Addon) */
    requiredBy: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type PlanStep = Static<typeof PlanStep>;
/** Schritte in topologischer Reihenfolge (Abhängigkeiten zuerst) */
export declare const InstallPlan: Type.TObject<{
    steps: Type.TArray<Type.TObject<{
        id: Type.TString;
        version: Type.TString;
        previousVersion: Type.TUnion<[Type.TString, Type.TNull]>;
        /** `enable`: passende Abhängigkeit ist installiert, aber inaktiv */
        action: Type.TUnion<[Type.TLiteral<"install">, Type.TLiteral<"update">, Type.TLiteral<"enable">]>;
        channel: Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>;
        catalog: Type.TString;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
        permissions: Type.TObject<{
            location: Type.TOptional<Type.TLiteral<"read">>;
            network: Type.TOptional<Type.TArray<Type.TString>>;
            history: Type.TOptional<Type.TLiteral<"write">>;
            upload: Type.TOptional<Type.TObject<{
                maxMb: Type.TInteger;
            }>>;
        }>;
        /** Von dieser Abhängigkeit gebraucht (`null` beim gewünschten Addon) */
        requiredBy: Type.TUnion<[Type.TString, Type.TNull]>;
    }>>;
}>;
export type InstallPlan = Static<typeof InstallPlan>;
export declare const MarketplaceInstallResult: Type.TObject<{
    installed: Type.TArray<Type.TObject<{
        id: Type.TString;
        version: Type.TString;
        name: Type.TString;
        description: Type.TString;
        license: Type.TString;
        categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
        source: Type.TUnion<[Type.TLiteral<"bundled">, Type.TLiteral<"upload">, Type.TLiteral<"folder">, Type.TLiteral<"catalog">]>;
        channel: Type.TUnion<[Type.TString, Type.TNull]>;
        update: Type.TUnion<[Type.TString, Type.TNull]>;
        updateNotes: Type.TUnion<[Type.TString, Type.TNull]>;
        enabled: Type.TBoolean;
        installedAt: Type.TNumber;
        runtime: Type.TUnion<[Type.TLiteral<"worker">, Type.TLiteral<"process">, Type.TLiteral<"none">]>;
        engines: Type.TObject<{
            voltgate: Type.TString;
        }>;
        dependencies: Type.TRecord<"^.*$", Type.TString>;
        permissions: Type.TObject<{
            location: Type.TOptional<Type.TLiteral<"read">>;
            network: Type.TOptional<Type.TArray<Type.TString>>;
            history: Type.TOptional<Type.TLiteral<"write">>;
            upload: Type.TOptional<Type.TObject<{
                maxMb: Type.TInteger;
            }>>;
        }>;
        confirmRequired: Type.TBoolean;
        hasSettings: Type.TBoolean;
        required: Type.TBoolean;
        strategies: Type.TArray<Type.TString>;
        status: Type.TObject<{
            state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
            error: Type.TUnion<[Type.TString, Type.TNull]>;
            restarts: Type.TInteger;
            nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>;
    }>>;
}>;
export type MarketplaceInstallResult = Static<typeof MarketplaceInstallResult>;
/** Update im Kanal des Addons; `confirm` bei Addons, die nicht offiziell sind */
export declare const AddonUpdateBody: Type.TObject<{
    confirm: Type.TOptional<Type.TBoolean>;
}>;
export type AddonUpdateBody = Static<typeof AddonUpdateBody>;
export declare const AddonChannelBody: Type.TObject<{
    channel: Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>;
}>;
export type AddonChannelBody = Static<typeof AddonChannelBody>;
/** Verfügbare Sprachen (Core, Addons, Sprachpakete) */
export declare const LocaleList: Type.TObject<{
    locales: Type.TArray<Type.TString>;
}>;
export type LocaleList = Static<typeof LocaleList>;

// ── schema/api/platform.d.ts ──
import Type, { type Static } from "typebox";
export declare const UpdateStatusSchema: Type.TObject<{
    id: Type.TString;
    state: Type.TUnion<[Type.TLiteral<"downloading">, Type.TLiteral<"installing">, Type.TLiteral<"verifying">, Type.TLiteral<"done">, Type.TLiteral<"failed">, Type.TLiteral<"rolled-back">]>;
    version: Type.TString;
    /** Grund bei `failed` und `rolled-back`, sonst `null` */
    error: Type.TUnion<[Type.TObject<{
        code: Type.TString;
        message: Type.TString;
        details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    }>, Type.TNull]>;
    at: Type.TString;
}>;
export type UpdateStatusSchema = Static<typeof UpdateStatusSchema>;
export declare const PlatformRelease: Type.TObject<{
    version: Type.TString;
    api: Type.TString;
    publishedAt: Type.TString;
    notes: Type.TString;
}>;
export type PlatformRelease = Static<typeof PlatformRelease>;
export declare const PlatformInfo: Type.TObject<{
    current: Type.TString;
    latest: Type.TUnion<[Type.TObject<{
        version: Type.TString;
        api: Type.TString;
        publishedAt: Type.TString;
        notes: Type.TString;
    }>, Type.TNull]>;
    updateAvailable: Type.TBoolean;
    canInstall: Type.TBoolean;
    /** Grund, warum sich das neueste Release nicht prüfen ließ */
    checkError: Type.TUnion<[Type.TObject<{
        code: Type.TString;
        message: Type.TString;
        details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    }>, Type.TNull]>;
    update: Type.TUnion<[Type.TObject<{
        id: Type.TString;
        state: Type.TUnion<[Type.TLiteral<"downloading">, Type.TLiteral<"installing">, Type.TLiteral<"verifying">, Type.TLiteral<"done">, Type.TLiteral<"failed">, Type.TLiteral<"rolled-back">]>;
        version: Type.TString;
        /** Grund bei `failed` und `rolled-back`, sonst `null` */
        error: Type.TUnion<[Type.TObject<{
            code: Type.TString;
            message: Type.TString;
            details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
        }>, Type.TNull]>;
        at: Type.TString;
    }>, Type.TNull]>;
}>;
export type PlatformInfo = Static<typeof PlatformInfo>;
export declare const PlatformQuery: Type.TObject<{
    refresh: Type.TOptional<Type.TLiteral<"1">>;
}>;
export type PlatformQuery = Static<typeof PlatformQuery>;
export declare const PlatformUpdateBody: Type.TObject<{
    version: Type.TString;
}>;
export type PlatformUpdateBody = Static<typeof PlatformUpdateBody>;
export declare const PlatformUpdateResponse: Type.TObject<{
    id: Type.TString;
}>;
export type PlatformUpdateResponse = Static<typeof PlatformUpdateResponse>;

// ── schema/api/system.d.ts ──
import Type, { type Static } from "typebox";
/** Angemeldeter Benutzer einer Sitzung */
export declare const SessionUser: Type.TObject<{
    id: Type.TInteger;
    name: Type.TString;
    login: Type.TString;
    role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
    passwordChange: Type.TBoolean;
}>;
export type SessionUser = Static<typeof SessionUser>;
export declare const SessionInfo: Type.TObject<{
    authenticated: Type.TBoolean;
    scope: Type.TUnion<[Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>, Type.TNull]>;
    user: Type.TUnion<[Type.TObject<{
        id: Type.TInteger;
        name: Type.TString;
        login: Type.TString;
        role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
        passwordChange: Type.TBoolean;
    }>, Type.TNull]>;
    switchable: Type.TUnion<[Type.TLiteral<"all">, Type.TArray<Type.TString>]>;
}>;
export type SessionInfo = Static<typeof SessionInfo>;
export declare const SystemInfo: Type.TObject<{
    version: Type.TString;
    api: Type.TString;
    setupRequired: Type.TBoolean;
    publicRead: Type.TBoolean;
    timezone: Type.TString;
    houseName: Type.TUnion<[Type.TString, Type.TNull]>;
    session: Type.TObject<{
        authenticated: Type.TBoolean;
        scope: Type.TUnion<[Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>, Type.TNull]>;
        user: Type.TUnion<[Type.TObject<{
            id: Type.TInteger;
            name: Type.TString;
            login: Type.TString;
            role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
            passwordChange: Type.TBoolean;
        }>, Type.TNull]>;
        switchable: Type.TUnion<[Type.TLiteral<"all">, Type.TArray<Type.TString>]>;
    }>;
}>;
export type SystemInfo = Static<typeof SystemInfo>;
export declare const SystemHealth: Type.TObject<{
    status: Type.TLiteral<"ok">;
    version: Type.TString;
    api: Type.TString;
    uptime: Type.TInteger;
    cycle: Type.TObject<{
        lastAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
        durationMs: Type.TUnion<[Type.TNumber, Type.TNull]>;
        skipped: Type.TInteger;
        count: Type.TInteger;
    }>;
    dryRun: Type.TBoolean;
}>;
export type SystemHealth = Static<typeof SystemHealth>;
export declare const SystemLogs: Type.TObject<{
    lines: Type.TArray<Type.TString>;
}>;
export type SystemLogs = Static<typeof SystemLogs>;
/** Log-Level zur Laufzeit (→ ADR-038) */
export declare const LogLevelStatus: Type.TObject<{
    level: Type.TUnion<[Type.TLiteral<"info">, Type.TLiteral<"debug">]>;
    until: Type.TUnion<[Type.TNumber, Type.TNull]>;
    duration: Type.TUnion<[Type.TUnion<[Type.TLiteral<"24h">, Type.TLiteral<"7d">, Type.TLiteral<"permanent">]>, Type.TNull]>;
    forced: Type.TBoolean;
    journal: Type.TBoolean;
}>;
export type LogLevelStatus = Static<typeof LogLevelStatus>;
/** Flach statt Union: Fastify entfernt unbekannte Felder vor der Prüfung einer Union */
export declare const LogLevelBody: Type.TObject<{
    level: Type.TUnion<[Type.TLiteral<"info">, Type.TLiteral<"debug">]>;
    duration: Type.TOptional<Type.TUnion<[Type.TLiteral<"24h">, Type.TLiteral<"7d">, Type.TLiteral<"permanent">]>>;
}>;
export type LogLevelBody = Static<typeof LogLevelBody>;
/** Zeitraum des Journal-Downloads (→ ADR-038) */
export declare const JournalRange: Type.TUnion<[Type.TLiteral<"today">, Type.TLiteral<"24h">, Type.TLiteral<"7d">]>;
export type JournalRange = Static<typeof JournalRange>;
export declare const JournalQuery: Type.TObject<{
    range: Type.TUnion<[Type.TLiteral<"today">, Type.TLiteral<"24h">, Type.TLiteral<"7d">]>;
}>;
export type JournalQuery = Static<typeof JournalQuery>;
export declare const I18nParams: Type.TObject<{
    lang: Type.TString;
}>;
export type I18nParams = Static<typeof I18nParams>;
/** Flaches Wörterbuch einer Sprache */
export declare const I18nMessages: Type.TRecord<"^.*$", Type.TString>;
export type I18nMessages = Static<typeof I18nMessages>;

// ── schema/api/users.d.ts ──
import Type, { type Static } from "typebox";
export declare const UserInfo: Type.TObject<{
    id: Type.TInteger;
    name: Type.TString;
    login: Type.TString;
    role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
    passwordChange: Type.TBoolean;
    lastLogin: Type.TUnion<[Type.TInteger, Type.TNull]>;
    grants: Type.TArray<Type.TString>;
}>;
export type UserInfo = Static<typeof UserInfo>;
export declare const UserList: Type.TObject<{
    users: Type.TArray<Type.TObject<{
        id: Type.TInteger;
        name: Type.TString;
        login: Type.TString;
        role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
        passwordChange: Type.TBoolean;
        lastLogin: Type.TUnion<[Type.TInteger, Type.TNull]>;
        grants: Type.TArray<Type.TString>;
    }>>;
}>;
export type UserList = Static<typeof UserList>;
export declare const UserCreateBody: Type.TObject<{
    name: Type.TString;
    login: Type.TString;
    role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
}>;
export type UserCreateBody = Static<typeof UserCreateBody>;
export declare const UserUpdateBody: Type.TObject<{
    name: Type.TOptional<Type.TString>;
    login: Type.TOptional<Type.TString>;
    role: Type.TOptional<Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>>;
}>;
export type UserUpdateBody = Static<typeof UserUpdateBody>;
/** Startpasswort: wird nur in dieser einen Antwort geliefert */
export declare const PasswordReset: Type.TObject<{
    password: Type.TString;
}>;
export type PasswordReset = Static<typeof PasswordReset>;
/** Neu angelegter Benutzer samt Startpasswort (nur dieses eine Mal) */
export declare const UserCreated: Type.TObject<{
    user: Type.TObject<{
        id: Type.TInteger;
        name: Type.TString;
        login: Type.TString;
        role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
        passwordChange: Type.TBoolean;
        lastLogin: Type.TUnion<[Type.TInteger, Type.TNull]>;
        grants: Type.TArray<Type.TString>;
    }>;
    password: Type.TString;
}>;
export type UserCreated = Static<typeof UserCreated>;
/** Freigaben eines Users: ersetzt die gespeicherte Liste */
export declare const UserGrantsBody: Type.TObject<{
    assets: Type.TArray<Type.TString>;
}>;
export type UserGrantsBody = Static<typeof UserGrantsBody>;
export declare const UserParams: Type.TObject<{
    id: Type.TInteger;
}>;
export type UserParams = Static<typeof UserParams>;

// ── schema/api/views.d.ts ──
import Type, { type Static } from "typebox";
/** View eines aktiven Addons; `module` ist die URL unter `/addons/<id>/<version>/` */
export declare const ViewInfo: Type.TObject<{
    addon: Type.TString;
    slot: Type.TUnion<[Type.TLiteral<"page">, Type.TLiteral<"dashboard.card">, Type.TLiteral<"consumer.actions">, Type.TLiteral<"storage.actions">, Type.TLiteral<"device.detail">, Type.TLiteral<"settings.section">]>;
    element: Type.TString;
    module: Type.TString;
    label: Type.TOptional<Type.TString>;
    icon: Type.TOptional<Type.TUnion<[Type.TLiteral<"home">, Type.TLiteral<"bolt">, Type.TLiteral<"sun">, Type.TLiteral<"battery">, Type.TLiteral<"grid">, Type.TLiteral<"plug">, Type.TLiteral<"car">, Type.TLiteral<"chart">, Type.TLiteral<"addons">, Type.TLiteral<"users">, Type.TLiteral<"user">, Type.TLiteral<"sliders">, Type.TLiteral<"pin">, Type.TLiteral<"clock">, Type.TLiteral<"layers">, Type.TLiteral<"door">, Type.TLiteral<"thermo">, Type.TLiteral<"washer">, Type.TLiteral<"dish">, Type.TLiteral<"lamp">, Type.TLiteral<"snow">, Type.TLiteral<"drop">, Type.TLiteral<"flame">, Type.TLiteral<"monitor">, Type.TLiteral<"radiator">, Type.TLiteral<"fan">, Type.TLiteral<"gauge">, Type.TLiteral<"tag">, Type.TLiteral<"cloud">, Type.TLiteral<"cloudsun">, Type.TLiteral<"shield">, Type.TLiteral<"check">, Type.TLiteral<"plus">, Type.TLiteral<"minus">, Type.TLiteral<"search">, Type.TLiteral<"chev-r">, Type.TLiteral<"chev-l">, Type.TLiteral<"chev-d">, Type.TLiteral<"chev-u">, Type.TLiteral<"arrow-r">, Type.TLiteral<"arrow-u">, Type.TLiteral<"arrow-d">, Type.TLiteral<"lock">, Type.TLiteral<"unlock">, Type.TLiteral<"eye">, Type.TLiteral<"key">, Type.TLiteral<"download">, Type.TLiteral<"upload">, Type.TLiteral<"refresh">, Type.TLiteral<"power">, Type.TLiteral<"star">, Type.TLiteral<"store">, Type.TLiteral<"wifi">, Type.TLiteral<"more">, Type.TLiteral<"x">, Type.TLiteral<"info">, Type.TLiteral<"alert">, Type.TLiteral<"grip">, Type.TLiteral<"logout">, Type.TLiteral<"globe">, Type.TLiteral<"calendar">, Type.TLiteral<"list">, Type.TLiteral<"tiles">, Type.TLiteral<"fuse">, Type.TLiteral<"sparkle">, Type.TLiteral<"code">, Type.TLiteral<"moon">, Type.TLiteral<"tablet">, Type.TLiteral<"phone">, Type.TLiteral<"edit">, Type.TLiteral<"trash">, Type.TLiteral<"filter">, Type.TLiteral<"link">, Type.TLiteral<"bell">, Type.TLiteral<"leaf">, Type.TLiteral<"pause">, Type.TLiteral<"sort">, Type.TLiteral<"menu">, Type.TLiteral<"panel-l">, Type.TLiteral<"panel-r">, Type.TLiteral<"box">, Type.TLiteral<"map">, Type.TLiteral<"stairs">, Type.TLiteral<"tree">]>>;
    path: Type.TOptional<Type.TString>;
    requires: Type.TArray<Type.TString>;
    order: Type.TInteger;
}>;
export type ViewInfo = Static<typeof ViewInfo>;
/**
 * Views nach `order`; `settings` enthält die Settings der Addons ohne Secrets (`ctx.addon.settings`),
 * `capabilities` die Capabilities der Geräte in der Anlage (für `requires`)
 */
export declare const ViewList: Type.TObject<{
    views: Type.TArray<Type.TObject<{
        addon: Type.TString;
        slot: Type.TUnion<[Type.TLiteral<"page">, Type.TLiteral<"dashboard.card">, Type.TLiteral<"consumer.actions">, Type.TLiteral<"storage.actions">, Type.TLiteral<"device.detail">, Type.TLiteral<"settings.section">]>;
        element: Type.TString;
        module: Type.TString;
        label: Type.TOptional<Type.TString>;
        icon: Type.TOptional<Type.TUnion<[Type.TLiteral<"home">, Type.TLiteral<"bolt">, Type.TLiteral<"sun">, Type.TLiteral<"battery">, Type.TLiteral<"grid">, Type.TLiteral<"plug">, Type.TLiteral<"car">, Type.TLiteral<"chart">, Type.TLiteral<"addons">, Type.TLiteral<"users">, Type.TLiteral<"user">, Type.TLiteral<"sliders">, Type.TLiteral<"pin">, Type.TLiteral<"clock">, Type.TLiteral<"layers">, Type.TLiteral<"door">, Type.TLiteral<"thermo">, Type.TLiteral<"washer">, Type.TLiteral<"dish">, Type.TLiteral<"lamp">, Type.TLiteral<"snow">, Type.TLiteral<"drop">, Type.TLiteral<"flame">, Type.TLiteral<"monitor">, Type.TLiteral<"radiator">, Type.TLiteral<"fan">, Type.TLiteral<"gauge">, Type.TLiteral<"tag">, Type.TLiteral<"cloud">, Type.TLiteral<"cloudsun">, Type.TLiteral<"shield">, Type.TLiteral<"check">, Type.TLiteral<"plus">, Type.TLiteral<"minus">, Type.TLiteral<"search">, Type.TLiteral<"chev-r">, Type.TLiteral<"chev-l">, Type.TLiteral<"chev-d">, Type.TLiteral<"chev-u">, Type.TLiteral<"arrow-r">, Type.TLiteral<"arrow-u">, Type.TLiteral<"arrow-d">, Type.TLiteral<"lock">, Type.TLiteral<"unlock">, Type.TLiteral<"eye">, Type.TLiteral<"key">, Type.TLiteral<"download">, Type.TLiteral<"upload">, Type.TLiteral<"refresh">, Type.TLiteral<"power">, Type.TLiteral<"star">, Type.TLiteral<"store">, Type.TLiteral<"wifi">, Type.TLiteral<"more">, Type.TLiteral<"x">, Type.TLiteral<"info">, Type.TLiteral<"alert">, Type.TLiteral<"grip">, Type.TLiteral<"logout">, Type.TLiteral<"globe">, Type.TLiteral<"calendar">, Type.TLiteral<"list">, Type.TLiteral<"tiles">, Type.TLiteral<"fuse">, Type.TLiteral<"sparkle">, Type.TLiteral<"code">, Type.TLiteral<"moon">, Type.TLiteral<"tablet">, Type.TLiteral<"phone">, Type.TLiteral<"edit">, Type.TLiteral<"trash">, Type.TLiteral<"filter">, Type.TLiteral<"link">, Type.TLiteral<"bell">, Type.TLiteral<"leaf">, Type.TLiteral<"pause">, Type.TLiteral<"sort">, Type.TLiteral<"menu">, Type.TLiteral<"panel-l">, Type.TLiteral<"panel-r">, Type.TLiteral<"box">, Type.TLiteral<"map">, Type.TLiteral<"stairs">, Type.TLiteral<"tree">]>>;
        path: Type.TOptional<Type.TString>;
        requires: Type.TArray<Type.TString>;
        order: Type.TInteger;
    }>>;
    capabilities: Type.TArray<Type.TString>;
    settings: Type.TRecord<"^.*$", Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>>;
}>;
export type ViewList = Static<typeof ViewList>;

// ── schema/api/ws.d.ts ──
import Type, { type Static } from "typebox";
/** Themen, die ein Client abonnieren kann */
export declare const WsTopic: Type.TUnion<[Type.TLiteral<"system">, Type.TLiteral<"addons">, Type.TLiteral<"datapoints">, Type.TLiteral<"site">, Type.TLiteral<"site.live">, Type.TLiteral<"control">, Type.TLiteral<"consumers">, Type.TLiteral<"discovery">, Type.TLiteral<"favorites">, Type.TLiteral<"notifications">]>;
export type WsTopic = Static<typeof WsTopic>;
/** Filter eines Abos; nur `datapoints` wertet ihn aus */
export declare const WsFilter: Type.TObject<{
    device: Type.TOptional<Type.TString>;
    capability: Type.TOptional<Type.TString>;
}>;
export type WsFilter = Static<typeof WsFilter>;
export declare const WsSubscribe: Type.TObject<{
    type: Type.TLiteral<"subscribe">;
    topic: Type.TUnion<[Type.TLiteral<"system">, Type.TLiteral<"addons">, Type.TLiteral<"datapoints">, Type.TLiteral<"site">, Type.TLiteral<"site.live">, Type.TLiteral<"control">, Type.TLiteral<"consumers">, Type.TLiteral<"discovery">, Type.TLiteral<"favorites">, Type.TLiteral<"notifications">]>;
    filter: Type.TOptional<Type.TObject<{
        device: Type.TOptional<Type.TString>;
        capability: Type.TOptional<Type.TString>;
    }>>;
}>;
export declare const WsUnsubscribe: Type.TObject<{
    type: Type.TLiteral<"unsubscribe">;
    topic: Type.TUnion<[Type.TLiteral<"system">, Type.TLiteral<"addons">, Type.TLiteral<"datapoints">, Type.TLiteral<"site">, Type.TLiteral<"site.live">, Type.TLiteral<"control">, Type.TLiteral<"consumers">, Type.TLiteral<"discovery">, Type.TLiteral<"favorites">, Type.TLiteral<"notifications">]>;
}>;
/** Nachrichten vom Client an den Core */
export declare const WsClientMessage: Type.TUnion<[Type.TObject<{
    type: Type.TLiteral<"subscribe">;
    topic: Type.TUnion<[Type.TLiteral<"system">, Type.TLiteral<"addons">, Type.TLiteral<"datapoints">, Type.TLiteral<"site">, Type.TLiteral<"site.live">, Type.TLiteral<"control">, Type.TLiteral<"consumers">, Type.TLiteral<"discovery">, Type.TLiteral<"favorites">, Type.TLiteral<"notifications">]>;
    filter: Type.TOptional<Type.TObject<{
        device: Type.TOptional<Type.TString>;
        capability: Type.TOptional<Type.TString>;
    }>>;
}>, Type.TObject<{
    type: Type.TLiteral<"unsubscribe">;
    topic: Type.TUnion<[Type.TLiteral<"system">, Type.TLiteral<"addons">, Type.TLiteral<"datapoints">, Type.TLiteral<"site">, Type.TLiteral<"site.live">, Type.TLiteral<"control">, Type.TLiteral<"consumers">, Type.TLiteral<"discovery">, Type.TLiteral<"favorites">, Type.TLiteral<"notifications">]>;
}>]>;
export type WsClientMessage = Static<typeof WsClientMessage>;
export declare const WsHello: Type.TObject<{
    type: Type.TLiteral<"hello">;
    api: Type.TString;
    version: Type.TString;
}>;
export declare const WsSystemEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"system">;
    payload: Type.TObject<{
        status: Type.TLiteral<"ok">;
        version: Type.TString;
        api: Type.TString;
        uptime: Type.TInteger;
        cycle: Type.TObject<{
            lastAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
            durationMs: Type.TUnion<[Type.TNumber, Type.TNull]>;
            skipped: Type.TInteger;
            count: Type.TInteger;
        }>;
        dryRun: Type.TBoolean;
    }>;
}>;
/** Statuswechsel der Addons; der Snapshot enthält alle Addons */
export declare const WsAddonsEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"addons">;
    payload: Type.TObject<{
        addons: Type.TArray<Type.TObject<{
            id: Type.TString;
            enabled: Type.TBoolean;
            status: Type.TObject<{
                state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
                error: Type.TUnion<[Type.TString, Type.TNull]>;
                restarts: Type.TInteger;
                nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
            }>;
        }>>;
    }>;
}>;
/** Datenpunkte: zuerst alle passenden, danach nur geänderte Werte und Qualitäten */
export declare const WsDatapointsEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"datapoints">;
    payload: Type.TObject<{
        datapoints: Type.TArray<Type.TObject<{
            device: Type.TString;
            capability: Type.TString;
            key: Type.TString;
            value: Type.TUnknown;
            unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
            ts: Type.TNumber;
            quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
        }>>;
    }>;
}>;
/** Anlagenbaum nach jedem Speichern */
export declare const WsSiteEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"site">;
    payload: Type.TObject<{
        nodes: Type.TArray<Type.TObject<{
            id: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
            name: Type.TString;
            parent: Type.TUnion<[Type.TString, Type.TNull]>;
            device: Type.TOptional<Type.TString>;
            capability: Type.TOptional<Type.TString>;
            settings: Type.TRecord<"^.*$", Type.TUnknown>;
        }>>;
    }>;
}>;
/** Werte der Anlage, höchstens einmal pro Sekunde und nur bei Änderung */
export declare const WsSiteLiveEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"site.live">;
    payload: Type.TObject<{
        ts: Type.TNumber;
        home: Type.TUnion<[Type.TNumber, Type.TNull]>;
        nodes: Type.TArray<Type.TObject<{
            id: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
            name: Type.TString;
            parent: Type.TUnion<[Type.TString, Type.TNull]>;
            power: Type.TUnion<[Type.TNumber, Type.TNull]>;
            soc: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
            quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
        }>>;
    }>;
}>;
/** Zusammenfassung jedes Regelzyklus; Snapshot ist der letzte Zyklus (oder `null`) */
export declare const WsControlEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"control">;
    payload: Type.TUnion<[Type.TObject<{
        cycle: Type.TInteger;
        ts: Type.TNumber;
        dryRun: Type.TBoolean;
        inputs: Type.TObject<{
            grid: Type.TUnion<[Type.TNumber, Type.TNull]>;
            pv: Type.TUnion<[Type.TNumber, Type.TNull]>;
            battery: Type.TUnion<[Type.TObject<{
                power: Type.TNumber;
                soc: Type.TNumber;
                priorityUntilSoc: Type.TNumber;
            }>, Type.TNull]>;
            reserve: Type.TNumber;
            available: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>;
        decisions: Type.TArray<Type.TObject<{
            consumer: Type.TString;
            action: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
            value: Type.TOptional<Type.TNumber>;
            phases: Type.TOptional<Type.TUnion<[Type.TLiteral<1>, Type.TLiteral<3>]>>;
            changed: Type.TBoolean;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
        directives: Type.TArray<Type.TObject<{
            addon: Type.TString;
            strategy: Type.TString;
            name: Type.TString;
            target: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
            value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
            until: Type.TNumber;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
        batteries: Type.TArray<Type.TObject<{
            storage: Type.TString;
            mode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
            changed: Type.TBoolean;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
        pause: Type.TUnion<[Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>, Type.TNull]>;
        limits: Type.TArray<Type.TObject<{
            node: Type.TString;
            maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
            maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
            w: Type.TNumber;
            a: Type.TNumber;
            currents: Type.TUnion<[Type.TArray<Type.TNumber>, Type.TNull]>;
            estimated: Type.TBoolean;
            limiting: Type.TBoolean;
        }>>;
    }>, Type.TNull]>;
}>;
/** Zustand aller Verbraucher, nur bei Änderung */
export declare const WsConsumersEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"consumers">;
    payload: Type.TObject<{
        dryRun: Type.TBoolean;
        consumers: Type.TArray<Type.TObject<{
            id: Type.TString;
            name: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
            device: Type.TUnion<[Type.TString, Type.TNull]>;
            priority: Type.TInteger;
            mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
            on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
            power: Type.TUnion<[Type.TNumber, Type.TNull]>;
            quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
            current: Type.TUnion<[Type.TNumber, Type.TNull]>;
            learnedPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
            sessionEnergy: Type.TNumber;
            reason: Type.TUnion<[Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>, Type.TNull]>;
            reachable: Type.TBoolean;
            manual: Type.TUnion<[Type.TObject<{
                mode: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
                since: Type.TNumber;
                until: Type.TUnion<[Type.TNumber, Type.TNull]>;
                current: Type.TOptional<Type.TNumber>;
            }>, Type.TNull]>;
            circuits: Type.TArray<Type.TString>;
            directive: Type.TUnion<[Type.TObject<{
                addon: Type.TString;
                strategy: Type.TString;
                name: Type.TString;
                target: Type.TString;
                kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
                value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
                until: Type.TNumber;
                reason: Type.TObject<{
                    key: Type.TString;
                    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                }>;
            }>, Type.TNull]>;
            threshold: Type.TUnion<[Type.TObject<{
                watts: Type.TUnion<[Type.TNumber, Type.TNull]>;
                need: Type.TUnion<[Type.TNumber, Type.TNull]>;
                sunShare: Type.TNumber;
                basis: Type.TUnion<[Type.TLiteral<"charger">, Type.TLiteral<"nominal">, Type.TLiteral<"learned">, Type.TNull]>;
            }>, Type.TNull]>;
        }>>;
    }>;
}>;
/** Inbox der Discovery nach jeder Suche und nach „Ignorieren“; nur für Admins */
export declare const WsDiscoveryEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"discovery">;
    payload: Type.TObject<{
        entries: Type.TArray<Type.TObject<{
            details: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>;
            service: Type.TOptional<Type.TObject<{
                type: Type.TString;
                name: Type.TString;
            }>>;
            type: Type.TString;
            name: Type.TString;
            host: Type.TString;
            mac: Type.TOptional<Type.TString>;
            config: Type.TRecord<"^.*$", Type.TUnknown>;
            id: Type.TString;
            addon: Type.TString;
            found: Type.TNumber;
        }>>;
        suggestions: Type.TArray<Type.TObject<{
            id: Type.TString;
            addon: Type.TString;
            action: Type.TUnion<[Type.TLiteral<"install">, Type.TLiteral<"enable">]>;
            catalog: Type.TUnion<[Type.TString, Type.TNull]>;
            tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
            name: Type.TString;
            texts: Type.TRecord<"^.*$", Type.TObject<{
                name: Type.TString;
                description: Type.TString;
                devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                    name: Type.TString;
                    description: Type.TOptional<Type.TString>;
                }>>>;
            }>>;
            service: Type.TObject<{
                host: Type.TString;
                addresses: Type.TArray<Type.TString>;
                type: Type.TString;
                name: Type.TString;
            }>;
            found: Type.TNumber;
        }>>;
        scanning: Type.TBoolean;
        lastScan: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>;
}>;
/** Favoriten eines Benutzers haben sich geändert (ohne Inhalt; die Liste liefert `GET /api/v1/favorites`) */
export declare const WsFavoritesEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"favorites">;
    payload: Type.TObject<{
        user: Type.TUnion<[Type.TInteger, Type.TNull]>;
    }>;
}>;
/** Benachrichtigungen je Gerät: Regel, Lauf oder Zustellung geändert (ohne Inhalt) */
export declare const WsNotificationsEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"notifications">;
    payload: Type.TObject<{
        asset: Type.TUnion<[Type.TString, Type.TNull]>;
    }>;
}>;
export declare const WsError: Type.TObject<{
    type: Type.TLiteral<"error">;
    code: Type.TString;
    message: Type.TString;
}>;
/** Nachrichten vom Core an den Client; `event` kommt beim Abonnieren zuerst als Snapshot */
export declare const WsServerMessage: Type.TUnion<[Type.TObject<{
    type: Type.TLiteral<"hello">;
    api: Type.TString;
    version: Type.TString;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"system">;
    payload: Type.TObject<{
        status: Type.TLiteral<"ok">;
        version: Type.TString;
        api: Type.TString;
        uptime: Type.TInteger;
        cycle: Type.TObject<{
            lastAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
            durationMs: Type.TUnion<[Type.TNumber, Type.TNull]>;
            skipped: Type.TInteger;
            count: Type.TInteger;
        }>;
        dryRun: Type.TBoolean;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"addons">;
    payload: Type.TObject<{
        addons: Type.TArray<Type.TObject<{
            id: Type.TString;
            enabled: Type.TBoolean;
            status: Type.TObject<{
                state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
                error: Type.TUnion<[Type.TString, Type.TNull]>;
                restarts: Type.TInteger;
                nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
            }>;
        }>>;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"datapoints">;
    payload: Type.TObject<{
        datapoints: Type.TArray<Type.TObject<{
            device: Type.TString;
            capability: Type.TString;
            key: Type.TString;
            value: Type.TUnknown;
            unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
            ts: Type.TNumber;
            quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
        }>>;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"site">;
    payload: Type.TObject<{
        nodes: Type.TArray<Type.TObject<{
            id: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
            name: Type.TString;
            parent: Type.TUnion<[Type.TString, Type.TNull]>;
            device: Type.TOptional<Type.TString>;
            capability: Type.TOptional<Type.TString>;
            settings: Type.TRecord<"^.*$", Type.TUnknown>;
        }>>;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"site.live">;
    payload: Type.TObject<{
        ts: Type.TNumber;
        home: Type.TUnion<[Type.TNumber, Type.TNull]>;
        nodes: Type.TArray<Type.TObject<{
            id: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
            name: Type.TString;
            parent: Type.TUnion<[Type.TString, Type.TNull]>;
            power: Type.TUnion<[Type.TNumber, Type.TNull]>;
            soc: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
            quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
        }>>;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"control">;
    payload: Type.TUnion<[Type.TObject<{
        cycle: Type.TInteger;
        ts: Type.TNumber;
        dryRun: Type.TBoolean;
        inputs: Type.TObject<{
            grid: Type.TUnion<[Type.TNumber, Type.TNull]>;
            pv: Type.TUnion<[Type.TNumber, Type.TNull]>;
            battery: Type.TUnion<[Type.TObject<{
                power: Type.TNumber;
                soc: Type.TNumber;
                priorityUntilSoc: Type.TNumber;
            }>, Type.TNull]>;
            reserve: Type.TNumber;
            available: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>;
        decisions: Type.TArray<Type.TObject<{
            consumer: Type.TString;
            action: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
            value: Type.TOptional<Type.TNumber>;
            phases: Type.TOptional<Type.TUnion<[Type.TLiteral<1>, Type.TLiteral<3>]>>;
            changed: Type.TBoolean;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
        directives: Type.TArray<Type.TObject<{
            addon: Type.TString;
            strategy: Type.TString;
            name: Type.TString;
            target: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
            value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
            until: Type.TNumber;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
        batteries: Type.TArray<Type.TObject<{
            storage: Type.TString;
            mode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
            changed: Type.TBoolean;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
        pause: Type.TUnion<[Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>, Type.TNull]>;
        limits: Type.TArray<Type.TObject<{
            node: Type.TString;
            maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
            maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
            w: Type.TNumber;
            a: Type.TNumber;
            currents: Type.TUnion<[Type.TArray<Type.TNumber>, Type.TNull]>;
            estimated: Type.TBoolean;
            limiting: Type.TBoolean;
        }>>;
    }>, Type.TNull]>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"consumers">;
    payload: Type.TObject<{
        dryRun: Type.TBoolean;
        consumers: Type.TArray<Type.TObject<{
            id: Type.TString;
            name: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
            device: Type.TUnion<[Type.TString, Type.TNull]>;
            priority: Type.TInteger;
            mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
            on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
            power: Type.TUnion<[Type.TNumber, Type.TNull]>;
            quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
            current: Type.TUnion<[Type.TNumber, Type.TNull]>;
            learnedPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
            sessionEnergy: Type.TNumber;
            reason: Type.TUnion<[Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>, Type.TNull]>;
            reachable: Type.TBoolean;
            manual: Type.TUnion<[Type.TObject<{
                mode: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
                since: Type.TNumber;
                until: Type.TUnion<[Type.TNumber, Type.TNull]>;
                current: Type.TOptional<Type.TNumber>;
            }>, Type.TNull]>;
            circuits: Type.TArray<Type.TString>;
            directive: Type.TUnion<[Type.TObject<{
                addon: Type.TString;
                strategy: Type.TString;
                name: Type.TString;
                target: Type.TString;
                kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
                value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
                until: Type.TNumber;
                reason: Type.TObject<{
                    key: Type.TString;
                    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                }>;
            }>, Type.TNull]>;
            threshold: Type.TUnion<[Type.TObject<{
                watts: Type.TUnion<[Type.TNumber, Type.TNull]>;
                need: Type.TUnion<[Type.TNumber, Type.TNull]>;
                sunShare: Type.TNumber;
                basis: Type.TUnion<[Type.TLiteral<"charger">, Type.TLiteral<"nominal">, Type.TLiteral<"learned">, Type.TNull]>;
            }>, Type.TNull]>;
        }>>;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"discovery">;
    payload: Type.TObject<{
        entries: Type.TArray<Type.TObject<{
            details: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>;
            service: Type.TOptional<Type.TObject<{
                type: Type.TString;
                name: Type.TString;
            }>>;
            type: Type.TString;
            name: Type.TString;
            host: Type.TString;
            mac: Type.TOptional<Type.TString>;
            config: Type.TRecord<"^.*$", Type.TUnknown>;
            id: Type.TString;
            addon: Type.TString;
            found: Type.TNumber;
        }>>;
        suggestions: Type.TArray<Type.TObject<{
            id: Type.TString;
            addon: Type.TString;
            action: Type.TUnion<[Type.TLiteral<"install">, Type.TLiteral<"enable">]>;
            catalog: Type.TUnion<[Type.TString, Type.TNull]>;
            tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
            name: Type.TString;
            texts: Type.TRecord<"^.*$", Type.TObject<{
                name: Type.TString;
                description: Type.TString;
                devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                    name: Type.TString;
                    description: Type.TOptional<Type.TString>;
                }>>>;
            }>>;
            service: Type.TObject<{
                host: Type.TString;
                addresses: Type.TArray<Type.TString>;
                type: Type.TString;
                name: Type.TString;
            }>;
            found: Type.TNumber;
        }>>;
        scanning: Type.TBoolean;
        lastScan: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"favorites">;
    payload: Type.TObject<{
        user: Type.TUnion<[Type.TInteger, Type.TNull]>;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    topic: Type.TLiteral<"notifications">;
    payload: Type.TObject<{
        asset: Type.TUnion<[Type.TString, Type.TNull]>;
    }>;
}>, Type.TObject<{
    type: Type.TLiteral<"error">;
    code: Type.TString;
    message: Type.TString;
}>]>;
export type WsServerMessage = Static<typeof WsServerMessage>;
/** Alle Nachrichten für die AsyncAPI-Beschreibung, nach Richtung */
export declare const WS_MESSAGES: {
    readonly send: {
        readonly subscribe: Type.TObject<{
            type: Type.TLiteral<"subscribe">;
            topic: Type.TUnion<[Type.TLiteral<"system">, Type.TLiteral<"addons">, Type.TLiteral<"datapoints">, Type.TLiteral<"site">, Type.TLiteral<"site.live">, Type.TLiteral<"control">, Type.TLiteral<"consumers">, Type.TLiteral<"discovery">, Type.TLiteral<"favorites">, Type.TLiteral<"notifications">]>;
            filter: Type.TOptional<Type.TObject<{
                device: Type.TOptional<Type.TString>;
                capability: Type.TOptional<Type.TString>;
            }>>;
        }>;
        readonly unsubscribe: Type.TObject<{
            type: Type.TLiteral<"unsubscribe">;
            topic: Type.TUnion<[Type.TLiteral<"system">, Type.TLiteral<"addons">, Type.TLiteral<"datapoints">, Type.TLiteral<"site">, Type.TLiteral<"site.live">, Type.TLiteral<"control">, Type.TLiteral<"consumers">, Type.TLiteral<"discovery">, Type.TLiteral<"favorites">, Type.TLiteral<"notifications">]>;
        }>;
    };
    readonly receive: {
        readonly hello: Type.TObject<{
            type: Type.TLiteral<"hello">;
            api: Type.TString;
            version: Type.TString;
        }>;
        readonly systemEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"system">;
            payload: Type.TObject<{
                status: Type.TLiteral<"ok">;
                version: Type.TString;
                api: Type.TString;
                uptime: Type.TInteger;
                cycle: Type.TObject<{
                    lastAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    durationMs: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    skipped: Type.TInteger;
                    count: Type.TInteger;
                }>;
                dryRun: Type.TBoolean;
            }>;
        }>;
        readonly addonsEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"addons">;
            payload: Type.TObject<{
                addons: Type.TArray<Type.TObject<{
                    id: Type.TString;
                    enabled: Type.TBoolean;
                    status: Type.TObject<{
                        state: Type.TUnion<[Type.TLiteral<"disabled">, Type.TLiteral<"starting">, Type.TLiteral<"running">, Type.TLiteral<"restarting">, Type.TLiteral<"failed">, Type.TLiteral<"stopped">]>;
                        error: Type.TUnion<[Type.TString, Type.TNull]>;
                        restarts: Type.TInteger;
                        nextRetryAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    }>;
                }>>;
            }>;
        }>;
        readonly datapointsEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"datapoints">;
            payload: Type.TObject<{
                datapoints: Type.TArray<Type.TObject<{
                    device: Type.TString;
                    capability: Type.TString;
                    key: Type.TString;
                    value: Type.TUnknown;
                    unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
                    ts: Type.TNumber;
                    quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
                }>>;
            }>;
        }>;
        readonly siteEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"site">;
            payload: Type.TObject<{
                nodes: Type.TArray<Type.TObject<{
                    id: Type.TString;
                    type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
                    name: Type.TString;
                    parent: Type.TUnion<[Type.TString, Type.TNull]>;
                    device: Type.TOptional<Type.TString>;
                    capability: Type.TOptional<Type.TString>;
                    settings: Type.TRecord<"^.*$", Type.TUnknown>;
                }>>;
            }>;
        }>;
        readonly siteLiveEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"site.live">;
            payload: Type.TObject<{
                ts: Type.TNumber;
                home: Type.TUnion<[Type.TNumber, Type.TNull]>;
                nodes: Type.TArray<Type.TObject<{
                    id: Type.TString;
                    type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
                    name: Type.TString;
                    parent: Type.TUnion<[Type.TString, Type.TNull]>;
                    power: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    soc: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
                    quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
                }>>;
            }>;
        }>;
        readonly controlEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"control">;
            payload: Type.TUnion<[Type.TObject<{
                cycle: Type.TInteger;
                ts: Type.TNumber;
                dryRun: Type.TBoolean;
                inputs: Type.TObject<{
                    grid: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    pv: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    battery: Type.TUnion<[Type.TObject<{
                        power: Type.TNumber;
                        soc: Type.TNumber;
                        priorityUntilSoc: Type.TNumber;
                    }>, Type.TNull]>;
                    reserve: Type.TNumber;
                    available: Type.TUnion<[Type.TNumber, Type.TNull]>;
                }>;
                decisions: Type.TArray<Type.TObject<{
                    consumer: Type.TString;
                    action: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
                    value: Type.TOptional<Type.TNumber>;
                    phases: Type.TOptional<Type.TUnion<[Type.TLiteral<1>, Type.TLiteral<3>]>>;
                    changed: Type.TBoolean;
                    reason: Type.TObject<{
                        key: Type.TString;
                        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                    }>;
                }>>;
                directives: Type.TArray<Type.TObject<{
                    addon: Type.TString;
                    strategy: Type.TString;
                    name: Type.TString;
                    target: Type.TString;
                    kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
                    value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
                    until: Type.TNumber;
                    reason: Type.TObject<{
                        key: Type.TString;
                        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                    }>;
                }>>;
                batteries: Type.TArray<Type.TObject<{
                    storage: Type.TString;
                    mode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
                    changed: Type.TBoolean;
                    reason: Type.TObject<{
                        key: Type.TString;
                        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                    }>;
                }>>;
                pause: Type.TUnion<[Type.TObject<{
                    key: Type.TString;
                    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                }>, Type.TNull]>;
                limits: Type.TArray<Type.TObject<{
                    node: Type.TString;
                    maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    w: Type.TNumber;
                    a: Type.TNumber;
                    currents: Type.TUnion<[Type.TArray<Type.TNumber>, Type.TNull]>;
                    estimated: Type.TBoolean;
                    limiting: Type.TBoolean;
                }>>;
            }>, Type.TNull]>;
        }>;
        readonly consumersEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"consumers">;
            payload: Type.TObject<{
                dryRun: Type.TBoolean;
                consumers: Type.TArray<Type.TObject<{
                    id: Type.TString;
                    name: Type.TString;
                    kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
                    device: Type.TUnion<[Type.TString, Type.TNull]>;
                    priority: Type.TInteger;
                    mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
                    on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
                    power: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
                    current: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    learnedPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    sessionEnergy: Type.TNumber;
                    reason: Type.TUnion<[Type.TObject<{
                        key: Type.TString;
                        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                    }>, Type.TNull]>;
                    reachable: Type.TBoolean;
                    manual: Type.TUnion<[Type.TObject<{
                        mode: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
                        since: Type.TNumber;
                        until: Type.TUnion<[Type.TNumber, Type.TNull]>;
                        current: Type.TOptional<Type.TNumber>;
                    }>, Type.TNull]>;
                    circuits: Type.TArray<Type.TString>;
                    directive: Type.TUnion<[Type.TObject<{
                        addon: Type.TString;
                        strategy: Type.TString;
                        name: Type.TString;
                        target: Type.TString;
                        kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
                        value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
                        until: Type.TNumber;
                        reason: Type.TObject<{
                            key: Type.TString;
                            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                        }>;
                    }>, Type.TNull]>;
                    threshold: Type.TUnion<[Type.TObject<{
                        watts: Type.TUnion<[Type.TNumber, Type.TNull]>;
                        need: Type.TUnion<[Type.TNumber, Type.TNull]>;
                        sunShare: Type.TNumber;
                        basis: Type.TUnion<[Type.TLiteral<"charger">, Type.TLiteral<"nominal">, Type.TLiteral<"learned">, Type.TNull]>;
                    }>, Type.TNull]>;
                }>>;
            }>;
        }>;
        readonly discoveryEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"discovery">;
            payload: Type.TObject<{
                entries: Type.TArray<Type.TObject<{
                    details: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>;
                    service: Type.TOptional<Type.TObject<{
                        type: Type.TString;
                        name: Type.TString;
                    }>>;
                    type: Type.TString;
                    name: Type.TString;
                    host: Type.TString;
                    mac: Type.TOptional<Type.TString>;
                    config: Type.TRecord<"^.*$", Type.TUnknown>;
                    id: Type.TString;
                    addon: Type.TString;
                    found: Type.TNumber;
                }>>;
                suggestions: Type.TArray<Type.TObject<{
                    id: Type.TString;
                    addon: Type.TString;
                    action: Type.TUnion<[Type.TLiteral<"install">, Type.TLiteral<"enable">]>;
                    catalog: Type.TUnion<[Type.TString, Type.TNull]>;
                    tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
                    name: Type.TString;
                    texts: Type.TRecord<"^.*$", Type.TObject<{
                        name: Type.TString;
                        description: Type.TString;
                        devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                            name: Type.TString;
                            description: Type.TOptional<Type.TString>;
                        }>>>;
                    }>>;
                    service: Type.TObject<{
                        host: Type.TString;
                        addresses: Type.TArray<Type.TString>;
                        type: Type.TString;
                        name: Type.TString;
                    }>;
                    found: Type.TNumber;
                }>>;
                scanning: Type.TBoolean;
                lastScan: Type.TUnion<[Type.TNumber, Type.TNull]>;
            }>;
        }>;
        readonly favoritesEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"favorites">;
            payload: Type.TObject<{
                user: Type.TUnion<[Type.TInteger, Type.TNull]>;
            }>;
        }>;
        readonly notificationsEvent: Type.TObject<{
            type: Type.TLiteral<"event">;
            topic: Type.TLiteral<"notifications">;
            payload: Type.TObject<{
                asset: Type.TUnion<[Type.TString, Type.TNull]>;
            }>;
        }>;
        readonly error: Type.TObject<{
            type: Type.TLiteral<"error">;
            code: Type.TString;
            message: Type.TString;
        }>;
    };
};

// ── schema/asset.d.ts ──
import Type, { type Static } from "typebox";
export declare const AssetFunction: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"service">]>;
export type AssetFunction = Static<typeof AssetFunction>;
export declare const Asset: Type.TObject<{
    id: Type.TString;
    device: Type.TString;
    function: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"service">]>;
    name: Type.TString;
    icon: Type.TUnion<[Type.TString, Type.TNull]>;
    room: Type.TUnion<[Type.TString, Type.TNull]>;
    circuit: Type.TUnion<[Type.TString, Type.TNull]>;
    switchable: Type.TBoolean;
    capability: Type.TUnion<[Type.TString, Type.TNull]>;
    settings: Type.TRecord<"^.*$", Type.TUnknown>;
    sort: Type.TInteger;
    created: Type.TNumber;
}>;
export type Asset = Static<typeof Asset>;
export declare const AssetList: Type.TObject<{
    assets: Type.TArray<Type.TObject<{
        id: Type.TString;
        device: Type.TString;
        function: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"service">]>;
        name: Type.TString;
        icon: Type.TUnion<[Type.TString, Type.TNull]>;
        room: Type.TUnion<[Type.TString, Type.TNull]>;
        circuit: Type.TUnion<[Type.TString, Type.TNull]>;
        switchable: Type.TBoolean;
        capability: Type.TUnion<[Type.TString, Type.TNull]>;
        settings: Type.TRecord<"^.*$", Type.TUnknown>;
        sort: Type.TInteger;
        created: Type.TNumber;
    }>>;
}>;
export type AssetList = Static<typeof AssetList>;
export declare const AssetParams: Type.TObject<{
    id: Type.TString;
}>;
export type AssetParams = Static<typeof AssetParams>;
/** Neues Gerät; ohne Angabe ohne Raum, ohne Stromkreis und ohne Erlaubnis */
export declare const AssetBody: Type.TObject<{
    switchable: Type.TOptional<Type.TBoolean>;
    function: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"service">]>;
    name: Type.TString;
    icon: Type.TOptional<Type.TUnion<[Type.TEnum<["home", "bolt", "sun", "battery", "grid", "plug", "car", "chart", "addons", "users", "user", "sliders", "pin", "clock", "layers", "door", "thermo", "washer", "dish", "lamp", "snow", "drop", "flame", "monitor", "radiator", "fan", "gauge", "tag", "cloud", "cloudsun", "shield", "check", "plus", "minus", "search", "chev-r", "chev-l", "chev-d", "chev-u", "arrow-r", "arrow-u", "arrow-d", "lock", "unlock", "eye", "key", "download", "upload", "refresh", "power", "star", "store", "wifi", "more", "x", "info", "alert", "grip", "logout", "globe", "calendar", "list", "tiles", "fuse", "sparkle", "code", "moon", "tablet", "phone", "edit", "trash", "filter", "link", "bell", "leaf", "pause", "sort", "menu", "panel-l", "panel-r", "box", "map", "stairs", "tree"]>, Type.TNull]>>;
    room: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    circuit: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
}>;
export type AssetBody = Static<typeof AssetBody>;
/** Ändern ersetzt alle Felder; „Schalten erlauben“ nur über `PUT …/switchable` */
export declare const AssetUpdateBody: Type.TObject<{
    function: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"service">]>;
    name: Type.TString;
    icon: Type.TOptional<Type.TUnion<[Type.TEnum<["home", "bolt", "sun", "battery", "grid", "plug", "car", "chart", "addons", "users", "user", "sliders", "pin", "clock", "layers", "door", "thermo", "washer", "dish", "lamp", "snow", "drop", "flame", "monitor", "radiator", "fan", "gauge", "tag", "cloud", "cloudsun", "shield", "check", "plus", "minus", "search", "chev-r", "chev-l", "chev-d", "chev-u", "arrow-r", "arrow-u", "arrow-d", "lock", "unlock", "eye", "key", "download", "upload", "refresh", "power", "star", "store", "wifi", "more", "x", "info", "alert", "grip", "logout", "globe", "calendar", "list", "tiles", "fuse", "sparkle", "code", "moon", "tablet", "phone", "edit", "trash", "filter", "link", "bell", "leaf", "pause", "sort", "menu", "panel-l", "panel-r", "box", "map", "stairs", "tree"]>, Type.TNull]>>;
    room: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    circuit: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
}>;
export type AssetUpdateBody = Static<typeof AssetUpdateBody>;
export declare const AssetSwitchableBody: Type.TObject<{
    switchable: Type.TBoolean;
}>;
export type AssetSwitchableBody = Static<typeof AssetSwitchableBody>;
/** Vorhandene Verbindung oder eine neue; alle Geräte entstehen in einer Transaktion */
export declare const AssetsCreateBody: Type.TObject<{
    device: Type.TUnion<[Type.TObject<{
        addon: Type.TString;
        type: Type.TString;
        name: Type.TString;
        config: Type.TRecord<"^.*$", Type.TUnknown>;
        enabled: Type.TOptional<Type.TBoolean>;
        provides: Type.TOptional<Type.TArray<Type.TString>>;
        model: Type.TOptional<Type.TString>;
        identity: Type.TOptional<Type.TString>;
    }>, Type.TObject<{
        id: Type.TString;
    }>]>;
    assets: Type.TArray<Type.TObject<{
        switchable: Type.TOptional<Type.TBoolean>;
        function: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"service">]>;
        name: Type.TString;
        icon: Type.TOptional<Type.TUnion<[Type.TEnum<["home", "bolt", "sun", "battery", "grid", "plug", "car", "chart", "addons", "users", "user", "sliders", "pin", "clock", "layers", "door", "thermo", "washer", "dish", "lamp", "snow", "drop", "flame", "monitor", "radiator", "fan", "gauge", "tag", "cloud", "cloudsun", "shield", "check", "plus", "minus", "search", "chev-r", "chev-l", "chev-d", "chev-u", "arrow-r", "arrow-u", "arrow-d", "lock", "unlock", "eye", "key", "download", "upload", "refresh", "power", "star", "store", "wifi", "more", "x", "info", "alert", "grip", "logout", "globe", "calendar", "list", "tiles", "fuse", "sparkle", "code", "moon", "tablet", "phone", "edit", "trash", "filter", "link", "bell", "leaf", "pause", "sort", "menu", "panel-l", "panel-r", "box", "map", "stairs", "tree"]>, Type.TNull]>>;
        room: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
        circuit: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
        settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    }>>;
}>;
export type AssetsCreateBody = Static<typeof AssetsCreateBody>;

// ── schema/backup.d.ts ──
import Type, { type Static } from "typebox";
export declare const CONFIG_BACKUP_FORMAT = "voltgate-config";
/**
 * Version des Export-Formats; ein Import nimmt nur bekannte Versionen an. Version 1 (bis 0.6) hat
 * den Anlagenbaum `site`, Version 2 Haus und Geräte, Version 3 dazu Benutzer, Freigaben, Favoriten
 * und Tokens; Version 1 wird beim Import umgewandelt.
 */
export declare const CONFIG_BACKUP_VERSION = 3;
export declare const BackupAddon: Type.TObject<{
    id: Type.TString;
    version: Type.TString;
    enabled: Type.TBoolean;
    settings: Type.TRecord<"^.*$", Type.TUnknown>;
}>;
export type BackupAddon = Static<typeof BackupAddon>;
export declare const BackupDevice: Type.TObject<{
    id: Type.TString;
    addon: Type.TString;
    type: Type.TString;
    name: Type.TString;
    config: Type.TRecord<"^.*$", Type.TUnknown>;
    enabled: Type.TBoolean;
    created: Type.TNumber;
    /** Beim Test erkannte Capabilities; fehlt = unbekannt */
    provides: Type.TOptional<Type.TArray<Type.TString>>;
    model: Type.TOptional<Type.TString>;
    /** Gespeicherte Kennung des Geräts; fehlt = noch keine */
    identity: Type.TOptional<Type.TString>;
    /** Kennung aus einem Verbindungstest bestätigt; fehlt = vorläufig */
    identityConfirmed: Type.TOptional<Type.TBoolean>;
}>;
export type BackupDevice = Static<typeof BackupDevice>;
/** Config einer Strategie für einen Knoten (Tabelle `strategy_targets`) */
export declare const BackupStrategyTarget: Type.TObject<{
    addon: Type.TString;
    strategy: Type.TString;
    node: Type.TString;
    enabled: Type.TBoolean;
    config: Type.TRecord<"^.*$", Type.TUnknown>;
}>;
export type BackupStrategyTarget = Static<typeof BackupStrategyTarget>;
/** Etagen, Räume, Stromkreise, Netzgrenzen und Vergütung für Einspeisung */
export declare const BackupHouse: Type.TObject<{
    floors: Type.TArray<Type.TObject<{
        id: Type.TString;
        level: Type.TInteger;
        name: Type.TUnion<[Type.TString, Type.TNull]>;
    }>>;
    rooms: Type.TArray<Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        floor: Type.TUnion<[Type.TString, Type.TNull]>;
        icon: Type.TString;
        sort: Type.TInteger;
    }>>;
    circuits: Type.TArray<Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        parent: Type.TUnion<[Type.TString, Type.TNull]>;
        maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
        maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
        meter: Type.TUnion<[Type.TString, Type.TNull]>;
        sort: Type.TInteger;
    }>>;
    grid: Type.TObject<{
        maxCurrent: Type.TOptional<Type.TNumber>;
        maxPower: Type.TOptional<Type.TNumber>;
    }>;
    /** Fehlt in älteren Backups = keine Vergütung eingetragen */
    feedIn: Type.TOptional<Type.TArray<Type.TObject<{
        from: Type.TUnion<[Type.TString, Type.TNull]>;
        price: Type.TNumber;
    }>>>;
}>;
export type BackupHouse = Static<typeof BackupHouse>;
/** Gerät wie in der API; `capability` wird beim Import nicht gelesen */
export declare const BackupAsset: Type.TObject<{
    function: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"service">]>;
    circuit: Type.TUnion<[Type.TString, Type.TNull]>;
    id: Type.TString;
    name: Type.TString;
    device: Type.TString;
    settings: Type.TRecord<"^.*$", Type.TUnknown>;
    sort: Type.TInteger;
    icon: Type.TUnion<[Type.TString, Type.TNull]>;
    created: Type.TNumber;
    switchable: Type.TBoolean;
    room: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type BackupAsset = Static<typeof BackupAsset>;
/** Benutzer mit scrypt-Hash des Passworts; ohne Sitzungen und `lastLogin` */
export declare const BackupUser: Type.TObject<{
    login: Type.TString;
    name: Type.TString;
    role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
    /** `scrypt$N$r$p$salt$hash`; ein fremdes Format lässt keine Anmeldung zu */
    passwordHash: Type.TString;
    passwordChange: Type.TBoolean;
    created: Type.TNumber;
}>;
export type BackupUser = Static<typeof BackupUser>;
/** Freigabe bzw. Favorit: Anmeldename → Gerät */
export declare const BackupUserAsset: Type.TObject<{
    user: Type.TString;
    asset: Type.TString;
}>;
export type BackupUserAsset = Static<typeof BackupUserAsset>;
/** Anordnung der Übersicht eines Benutzers (Anmeldename) */
export declare const BackupDashboard: Type.TObject<{
    user: Type.TString;
    layout: Type.TObject<{
        kpis: Type.TOptional<Type.TArray<Type.TString>>;
        main: Type.TOptional<Type.TArray<Type.TString>>;
        cards: Type.TOptional<Type.TArray<Type.TString>>;
        devices: Type.TOptional<Type.TArray<Type.TString>>;
        cardOptions: Type.TOptional<Type.TRecord<"^.*$", Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>>;
    }>;
}>;
export type BackupDashboard = Static<typeof BackupDashboard>;
/** API-Token mit sha256 (Hex); `createdBy` = Anmeldename oder null */
export declare const BackupToken: Type.TObject<{
    name: Type.TString;
    scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
    hash: Type.TString;
    createdBy: Type.TUnion<[Type.TString, Type.TNull]>;
    created: Type.TNumber;
}>;
export type BackupToken = Static<typeof BackupToken>;
/** Secrets in Addon-Settings und Gerätekonfigurationen bleiben mit `secret.key` verschlüsselt */
export declare const ConfigBackup: Type.TObject<{
    format: Type.TLiteral<"voltgate-config">;
    version: Type.TInteger;
    created: Type.TNumber;
    coreVersion: Type.TString;
    /** Nur Version 1: alter Anlagenbaum */
    site: Type.TOptional<Type.TObject<{
        nodes: Type.TArray<Type.TObject<{
            id: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
            name: Type.TString;
            parent: Type.TUnion<[Type.TString, Type.TNull]>;
            device: Type.TOptional<Type.TString>;
            capability: Type.TOptional<Type.TString>;
            settings: Type.TRecord<"^.*$", Type.TUnknown>;
        }>>;
    }>>;
    /** Ab Version 2 */
    house: Type.TOptional<Type.TObject<{
        floors: Type.TArray<Type.TObject<{
            id: Type.TString;
            level: Type.TInteger;
            name: Type.TUnion<[Type.TString, Type.TNull]>;
        }>>;
        rooms: Type.TArray<Type.TObject<{
            id: Type.TString;
            name: Type.TString;
            floor: Type.TUnion<[Type.TString, Type.TNull]>;
            icon: Type.TString;
            sort: Type.TInteger;
        }>>;
        circuits: Type.TArray<Type.TObject<{
            id: Type.TString;
            name: Type.TString;
            parent: Type.TUnion<[Type.TString, Type.TNull]>;
            maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
            maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
            meter: Type.TUnion<[Type.TString, Type.TNull]>;
            sort: Type.TInteger;
        }>>;
        grid: Type.TObject<{
            maxCurrent: Type.TOptional<Type.TNumber>;
            maxPower: Type.TOptional<Type.TNumber>;
        }>;
        /** Fehlt in älteren Backups = keine Vergütung eingetragen */
        feedIn: Type.TOptional<Type.TArray<Type.TObject<{
            from: Type.TUnion<[Type.TString, Type.TNull]>;
            price: Type.TNumber;
        }>>>;
    }>>;
    /** Ab Version 2 */
    assets: Type.TOptional<Type.TArray<Type.TObject<{
        function: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"service">]>;
        circuit: Type.TUnion<[Type.TString, Type.TNull]>;
        id: Type.TString;
        name: Type.TString;
        device: Type.TString;
        settings: Type.TRecord<"^.*$", Type.TUnknown>;
        sort: Type.TInteger;
        icon: Type.TUnion<[Type.TString, Type.TNull]>;
        created: Type.TNumber;
        switchable: Type.TBoolean;
        room: Type.TUnion<[Type.TString, Type.TNull]>;
    }>>>;
    addons: Type.TArray<Type.TObject<{
        id: Type.TString;
        version: Type.TString;
        enabled: Type.TBoolean;
        settings: Type.TRecord<"^.*$", Type.TUnknown>;
    }>>;
    devices: Type.TArray<Type.TObject<{
        id: Type.TString;
        addon: Type.TString;
        type: Type.TString;
        name: Type.TString;
        config: Type.TRecord<"^.*$", Type.TUnknown>;
        enabled: Type.TBoolean;
        created: Type.TNumber;
        /** Beim Test erkannte Capabilities; fehlt = unbekannt */
        provides: Type.TOptional<Type.TArray<Type.TString>>;
        model: Type.TOptional<Type.TString>;
        /** Gespeicherte Kennung des Geräts; fehlt = noch keine */
        identity: Type.TOptional<Type.TString>;
        /** Kennung aus einem Verbindungstest bestätigt; fehlt = vorläufig */
        identityConfirmed: Type.TOptional<Type.TBoolean>;
    }>>;
    strategyTargets: Type.TOptional<Type.TArray<Type.TObject<{
        addon: Type.TString;
        strategy: Type.TString;
        node: Type.TString;
        enabled: Type.TBoolean;
        config: Type.TRecord<"^.*$", Type.TUnknown>;
    }>>>;
    settings: Type.TRecord<"^.*$", Type.TUnknown>;
    /** Ab Version 3; die Datei enthält damit Hashes von Passwörtern und Tokens */
    users: Type.TOptional<Type.TArray<Type.TObject<{
        login: Type.TString;
        name: Type.TString;
        role: Type.TUnion<[Type.TLiteral<"admin">, Type.TLiteral<"user">]>;
        /** `scrypt$N$r$p$salt$hash`; ein fremdes Format lässt keine Anmeldung zu */
        passwordHash: Type.TString;
        passwordChange: Type.TBoolean;
        created: Type.TNumber;
    }>>>;
    /** Ab Version 3 */
    grants: Type.TOptional<Type.TArray<Type.TObject<{
        user: Type.TString;
        asset: Type.TString;
    }>>>;
    /** Ab Version 3, je Benutzer in der Reihenfolge des Setzens */
    favorites: Type.TOptional<Type.TArray<Type.TObject<{
        user: Type.TString;
        asset: Type.TString;
    }>>>;
    /** Ab Version 3 */
    tokens: Type.TOptional<Type.TArray<Type.TObject<{
        name: Type.TString;
        scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
        hash: Type.TString;
        createdBy: Type.TUnion<[Type.TString, Type.TNull]>;
        created: Type.TNumber;
    }>>>;
    /** Ab Version 3 (ab 0.14), Anordnung der Übersicht je Benutzer */
    dashboards: Type.TOptional<Type.TArray<Type.TObject<{
        user: Type.TString;
        layout: Type.TObject<{
            kpis: Type.TOptional<Type.TArray<Type.TString>>;
            main: Type.TOptional<Type.TArray<Type.TString>>;
            cards: Type.TOptional<Type.TArray<Type.TString>>;
            devices: Type.TOptional<Type.TArray<Type.TString>>;
            cardOptions: Type.TOptional<Type.TRecord<"^.*$", Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>>;
        }>;
    }>>>;
    /** Ab Version 3 (ab 0.29), Benachrichtigungen je Gerät; ohne gelten die Vorgaben */
    notifications: Type.TOptional<Type.TArray<Type.TObject<{
        asset: Type.TString;
        rules: Type.TObject<{
            started: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
            finished: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
            unreachable: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
            planMissed: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
        }>;
        threshold: Type.TUnion<[Type.TNumber, Type.TNull]>;
        delay: Type.TUnion<[Type.TInteger, Type.TNull]>;
    }>>>;
}>;
export type ConfigBackup = Static<typeof ConfigBackup>;
export declare const ConfigImportQuery: Type.TObject<{
    preview: Type.TOptional<Type.TBoolean>;
}>;
export type ConfigImportQuery = Static<typeof ConfigImportQuery>;
export declare const ConfigImportResult: Type.TObject<{
    applied: Type.TBoolean;
    /** Die Dienste lesen die Konfiguration beim Start; ein Neustart übernimmt sie */
    restartRequired: Type.TBoolean;
    assets: Type.TInteger;
    circuits: Type.TInteger;
    dropped: Type.TArray<Type.TString>;
    devices: Type.TInteger;
    skippedDevices: Type.TArray<Type.TString>;
    addons: Type.TArray<Type.TString>;
    missingAddons: Type.TArray<Type.TObject<{
        id: Type.TString;
        version: Type.TString;
    }>>;
    settings: Type.TArray<Type.TString>;
    users: Type.TUnion<[Type.TInteger, Type.TNull]>;
    tokens: Type.TUnion<[Type.TInteger, Type.TNull]>;
    secretsReadable: Type.TBoolean;
}>;
export type ConfigImportResult = Static<typeof ConfigImportResult>;

// ── schema/capabilities.d.ts ──
import Type, { type Static } from "typebox";
/** `meter.power@1`; Addon-Capabilities `<addon-id>.<name>@<n>` */
export declare const CAPABILITY_ID_PATTERN = "^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)*@[1-9][0-9]{0,2}$";
export declare const CapabilityId: Type.TString;
export declare const Unit: Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>;
export type Unit = Static<typeof Unit>;
export declare const DatapointType: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
export type DatapointType = Static<typeof DatapointType>;
/**
 * Datenpunkt oder Argument eines Befehls. `enum` und `integer` erlauben `values`, `list` hat
 * Zahlen (`item`), `slots` sind `[{start, end, <slotKey>}]` mit Zeiten in ms.
 */
export declare const DatapointDef: Type.TObject<{
    key: Type.TString;
    type: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
    label: Type.TString;
    unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
    optional: Type.TOptional<Type.TBoolean>;
    min: Type.TOptional<Type.TNumber>;
    max: Type.TOptional<Type.TNumber>;
    values: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
    item: Type.TOptional<Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">]>>;
    slotKey: Type.TOptional<Type.TString>;
}>;
export type DatapointDef = Static<typeof DatapointDef>;
/** Befehl; `confirms` ordnet Datenpunkten das Argument zu, das sie nach dem Befehl melden müssen */
export declare const CommandDef: Type.TObject<{
    name: Type.TString;
    label: Type.TString;
    args: Type.TArray<Type.TObject<{
        key: Type.TString;
        type: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
        label: Type.TString;
        unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
        optional: Type.TOptional<Type.TBoolean>;
        min: Type.TOptional<Type.TNumber>;
        max: Type.TOptional<Type.TNumber>;
        values: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
        item: Type.TOptional<Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">]>>;
        slotKey: Type.TOptional<Type.TString>;
    }>>;
    confirms: Type.TOptional<Type.TRecord<"^.*$", Type.TString>>;
}>;
export type CommandDef = Static<typeof CommandDef>;
export declare const CapabilityDef: Type.TObject<{
    id: Type.TString;
    name: Type.TString;
    datapoints: Type.TArray<Type.TObject<{
        key: Type.TString;
        type: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
        label: Type.TString;
        unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
        optional: Type.TOptional<Type.TBoolean>;
        min: Type.TOptional<Type.TNumber>;
        max: Type.TOptional<Type.TNumber>;
        values: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
        item: Type.TOptional<Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">]>>;
        slotKey: Type.TOptional<Type.TString>;
    }>>;
    commands: Type.TOptional<Type.TArray<Type.TObject<{
        name: Type.TString;
        label: Type.TString;
        args: Type.TArray<Type.TObject<{
            key: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
            label: Type.TString;
            unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
            optional: Type.TOptional<Type.TBoolean>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            values: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            item: Type.TOptional<Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">]>>;
            slotKey: Type.TOptional<Type.TString>;
        }>>;
        confirms: Type.TOptional<Type.TRecord<"^.*$", Type.TString>>;
    }>>>;
}>;
export type CapabilityDef = Static<typeof CapabilityDef>;
export declare const Quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
export type Quality = Static<typeof Quality>;
/** Wert eines Datenpunkts mit Zeitstempel (Core-Uhr, ms) und Qualität */
export declare const DatapointEntry: Type.TObject<{
    device: Type.TString;
    capability: Type.TString;
    key: Type.TString;
    value: Type.TUnknown;
    unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
    ts: Type.TNumber;
    quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
}>;
export type DatapointEntry = Static<typeof DatapointEntry>;

// ── schema/catalog.d.ts ──
import Type, { type Static } from "typebox";
export declare const INDEX_FILE = "index.json";
export declare const SHA256_HEX_PATTERN = "^[0-9a-f]{64}$";
export declare const CatalogChannel: Type.TUnion<[Type.TLiteral<"stable">, Type.TLiteral<"beta">]>;
export type CatalogChannel = Static<typeof CatalogChannel>;
export declare const CATALOG_CHANNELS: readonly CatalogChannel[];
/** Stufe im offiziellen Katalog; Einträge fremder Kataloge gelten als `third-party` */
export declare const CatalogEntryTier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">]>;
export type CatalogEntryTier = Static<typeof CatalogEntryTier>;
/** Längste Namen und Beschreibungen in den Texten des Index */
export declare const CATALOG_NAME_MAX = 200;
export declare const CATALOG_DESCRIPTION_MAX = 2000;
/** Name und Beschreibung eines Gerätetyps in einer Sprache */
export declare const CatalogDeviceText: Type.TObject<{
    name: Type.TString;
    description: Type.TOptional<Type.TString>;
}>;
export type CatalogDeviceText = Static<typeof CatalogDeviceText>;
/**
 * Name und Beschreibung je Sprache (aus den Texten des Addons, für Suche und Anzeige), dazu die
 * Texte der Gerätetypen, damit die Shell sie vor der Installation zeigen kann
 */
export declare const CatalogTexts: Type.TRecord<"^.*$", Type.TObject<{
    name: Type.TString;
    description: Type.TString;
    devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
        name: Type.TString;
        description: Type.TOptional<Type.TString>;
    }>>>;
}>>;
export type CatalogTexts = Static<typeof CatalogTexts>;
/** Gerätetyp im Auszug: was der Dialog „Gerät hinzufügen“ vor der Installation braucht */
export declare const CatalogDeviceType: Type.TObject<{
    type: Type.TString;
    name: Type.TString;
    description: Type.TOptional<Type.TString>;
    recommended: Type.TOptional<Type.TBoolean>;
    provides: Type.TArray<Type.TString>;
}>;
export type CatalogDeviceType = Static<typeof CatalogDeviceType>;
/**
 * Discovery im Auszug: nur mDNS (eine eigene Suche braucht das laufende Addon). `mdns` nur nach dem
 * alten Muster (Cores bis 0.10), damit ältere Cores den Index lesen; die übrigen Typen in `extraMdns`
 */
export declare const CatalogDiscovery: Type.TObject<{
    mdns: Type.TOptional<Type.TArray<Type.TString>>;
    extraMdns: Type.TOptional<Type.TArray<Type.TString>>;
}>;
export type CatalogDiscovery = Static<typeof CatalogDiscovery>;
/**
 * Berechtigungen, die Core 0.8.0 kannte; geschlossen wie damals, damit ältere Cores den Index lesen.
 * Neue Berechtigungen kommen nie hierher, sondern nach `extraPermissions`.
 */
export declare const CatalogBasePermissions: Type.TObject<{
    network: Type.TOptional<Type.TArray<Type.TString>>;
    history: Type.TOptional<Type.TLiteral<"write">>;
    upload: Type.TOptional<Type.TObject<{
        maxMb: Type.TInteger;
    }>>;
}>;
export type CatalogBasePermissions = Static<typeof CatalogBasePermissions>;
/**
 * Berechtigungen ab Plattform-API `beta.36` (offen, auch für künftige Berechtigungen);
 * `permissionsOf` führt sie mit `permissions` zusammen
 */
export declare const CatalogExtraPermissions: Type.TObject<{
    location: Type.TOptional<Type.TLiteral<"read">>;
}>;
export type CatalogExtraPermissions = Static<typeof CatalogExtraPermissions>;
export declare const CatalogManifest: Type.TObject<{
    name: Type.TString;
    description: Type.TString;
    categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
    dependencies: Type.TRecord<"^.*$", Type.TString>;
    permissions: Type.TObject<{
        network: Type.TOptional<Type.TArray<Type.TString>>;
        history: Type.TOptional<Type.TLiteral<"write">>;
        upload: Type.TOptional<Type.TObject<{
            maxMb: Type.TInteger;
        }>>;
    }>;
    extraPermissions: Type.TOptional<Type.TObject<{
        location: Type.TOptional<Type.TLiteral<"read">>;
    }>>;
    engines: Type.TObject<{
        voltgate: Type.TString;
    }>;
    /** Sprachen eines Sprachpakets (`locales` im Manifest) */
    locales: Type.TArray<Type.TString>;
    texts: Type.TRecord<"^.*$", Type.TObject<{
        name: Type.TString;
        description: Type.TString;
        devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
            name: Type.TString;
            description: Type.TOptional<Type.TString>;
        }>>>;
    }>>;
    devices: Type.TOptional<Type.TArray<Type.TObject<{
        type: Type.TString;
        name: Type.TString;
        description: Type.TOptional<Type.TString>;
        recommended: Type.TOptional<Type.TBoolean>;
        provides: Type.TArray<Type.TString>;
    }>>>;
    discovery: Type.TOptional<Type.TObject<{
        mdns: Type.TOptional<Type.TArray<Type.TString>>;
        extraMdns: Type.TOptional<Type.TArray<Type.TString>>;
    }>>;
}>;
export type CatalogManifest = Static<typeof CatalogManifest>;
/** Höchstlänge der Release-Hinweise im Index (Abschnitt aus RELEASES.md) */
export declare const CATALOG_NOTES_MAX = 4000;
/** Kalendertag `YYYY-MM-DD` */
export declare const DATE_PATTERN = "^\\d{4}-\\d{2}-\\d{2}$";
export declare const CatalogRelease: Type.TObject<{
    version: Type.TString;
    /** Unveränderliches Release-Asset (ZIP) */
    url: Type.TString;
    sha256: Type.TString;
    manifest: Type.TObject<{
        name: Type.TString;
        description: Type.TString;
        categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
        dependencies: Type.TRecord<"^.*$", Type.TString>;
        permissions: Type.TObject<{
            network: Type.TOptional<Type.TArray<Type.TString>>;
            history: Type.TOptional<Type.TLiteral<"write">>;
            upload: Type.TOptional<Type.TObject<{
                maxMb: Type.TInteger;
            }>>;
        }>;
        extraPermissions: Type.TOptional<Type.TObject<{
            location: Type.TOptional<Type.TLiteral<"read">>;
        }>>;
        engines: Type.TObject<{
            voltgate: Type.TString;
        }>;
        /** Sprachen eines Sprachpakets (`locales` im Manifest) */
        locales: Type.TArray<Type.TString>;
        texts: Type.TRecord<"^.*$", Type.TObject<{
            name: Type.TString;
            description: Type.TString;
            devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                name: Type.TString;
                description: Type.TOptional<Type.TString>;
            }>>>;
        }>>;
        devices: Type.TOptional<Type.TArray<Type.TObject<{
            type: Type.TString;
            name: Type.TString;
            description: Type.TOptional<Type.TString>;
            recommended: Type.TOptional<Type.TBoolean>;
            provides: Type.TArray<Type.TString>;
        }>>>;
        discovery: Type.TOptional<Type.TObject<{
            mdns: Type.TOptional<Type.TArray<Type.TString>>;
            extraMdns: Type.TOptional<Type.TArray<Type.TString>>;
        }>>;
    }>;
    /** Tag der Veröffentlichung (Datum der Überschrift in RELEASES.md) */
    published: Type.TOptional<Type.TString>;
    /** Release-Hinweise als Klartext (Abschnitt der Version in RELEASES.md) */
    notes: Type.TOptional<Type.TString>;
}>;
export type CatalogRelease = Static<typeof CatalogRelease>;
export declare const CatalogIndexEntry: Type.TObject<{
    id: Type.TString;
    tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">]>;
    homepage: Type.TString;
    license: Type.TString;
    /** Tag der Aufnahme in den Katalog; daraus „neu“ im Marketplace */
    added: Type.TOptional<Type.TString>;
    channels: Type.TObject<{
        stable: Type.TOptional<Type.TObject<{
            version: Type.TString;
            /** Unveränderliches Release-Asset (ZIP) */
            url: Type.TString;
            sha256: Type.TString;
            manifest: Type.TObject<{
                name: Type.TString;
                description: Type.TString;
                categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
                dependencies: Type.TRecord<"^.*$", Type.TString>;
                permissions: Type.TObject<{
                    network: Type.TOptional<Type.TArray<Type.TString>>;
                    history: Type.TOptional<Type.TLiteral<"write">>;
                    upload: Type.TOptional<Type.TObject<{
                        maxMb: Type.TInteger;
                    }>>;
                }>;
                extraPermissions: Type.TOptional<Type.TObject<{
                    location: Type.TOptional<Type.TLiteral<"read">>;
                }>>;
                engines: Type.TObject<{
                    voltgate: Type.TString;
                }>;
                /** Sprachen eines Sprachpakets (`locales` im Manifest) */
                locales: Type.TArray<Type.TString>;
                texts: Type.TRecord<"^.*$", Type.TObject<{
                    name: Type.TString;
                    description: Type.TString;
                    devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                        name: Type.TString;
                        description: Type.TOptional<Type.TString>;
                    }>>>;
                }>>;
                devices: Type.TOptional<Type.TArray<Type.TObject<{
                    type: Type.TString;
                    name: Type.TString;
                    description: Type.TOptional<Type.TString>;
                    recommended: Type.TOptional<Type.TBoolean>;
                    provides: Type.TArray<Type.TString>;
                }>>>;
                discovery: Type.TOptional<Type.TObject<{
                    mdns: Type.TOptional<Type.TArray<Type.TString>>;
                    extraMdns: Type.TOptional<Type.TArray<Type.TString>>;
                }>>;
            }>;
            /** Tag der Veröffentlichung (Datum der Überschrift in RELEASES.md) */
            published: Type.TOptional<Type.TString>;
            /** Release-Hinweise als Klartext (Abschnitt der Version in RELEASES.md) */
            notes: Type.TOptional<Type.TString>;
        }>>;
        beta: Type.TOptional<Type.TObject<{
            version: Type.TString;
            /** Unveränderliches Release-Asset (ZIP) */
            url: Type.TString;
            sha256: Type.TString;
            manifest: Type.TObject<{
                name: Type.TString;
                description: Type.TString;
                categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
                dependencies: Type.TRecord<"^.*$", Type.TString>;
                permissions: Type.TObject<{
                    network: Type.TOptional<Type.TArray<Type.TString>>;
                    history: Type.TOptional<Type.TLiteral<"write">>;
                    upload: Type.TOptional<Type.TObject<{
                        maxMb: Type.TInteger;
                    }>>;
                }>;
                extraPermissions: Type.TOptional<Type.TObject<{
                    location: Type.TOptional<Type.TLiteral<"read">>;
                }>>;
                engines: Type.TObject<{
                    voltgate: Type.TString;
                }>;
                /** Sprachen eines Sprachpakets (`locales` im Manifest) */
                locales: Type.TArray<Type.TString>;
                texts: Type.TRecord<"^.*$", Type.TObject<{
                    name: Type.TString;
                    description: Type.TString;
                    devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                        name: Type.TString;
                        description: Type.TOptional<Type.TString>;
                    }>>>;
                }>>;
                devices: Type.TOptional<Type.TArray<Type.TObject<{
                    type: Type.TString;
                    name: Type.TString;
                    description: Type.TOptional<Type.TString>;
                    recommended: Type.TOptional<Type.TBoolean>;
                    provides: Type.TArray<Type.TString>;
                }>>>;
                discovery: Type.TOptional<Type.TObject<{
                    mdns: Type.TOptional<Type.TArray<Type.TString>>;
                    extraMdns: Type.TOptional<Type.TArray<Type.TString>>;
                }>>;
            }>;
            /** Tag der Veröffentlichung (Datum der Überschrift in RELEASES.md) */
            published: Type.TOptional<Type.TString>;
            /** Release-Hinweise als Klartext (Abschnitt der Version in RELEASES.md) */
            notes: Type.TOptional<Type.TString>;
        }>>;
    }>;
}>;
export type CatalogIndexEntry = Static<typeof CatalogIndexEntry>;
export declare const CatalogIndex: Type.TObject<{
    generated: Type.TString;
    entries: Type.TArray<Type.TObject<{
        id: Type.TString;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">]>;
        homepage: Type.TString;
        license: Type.TString;
        /** Tag der Aufnahme in den Katalog; daraus „neu“ im Marketplace */
        added: Type.TOptional<Type.TString>;
        channels: Type.TObject<{
            stable: Type.TOptional<Type.TObject<{
                version: Type.TString;
                /** Unveränderliches Release-Asset (ZIP) */
                url: Type.TString;
                sha256: Type.TString;
                manifest: Type.TObject<{
                    name: Type.TString;
                    description: Type.TString;
                    categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
                    dependencies: Type.TRecord<"^.*$", Type.TString>;
                    permissions: Type.TObject<{
                        network: Type.TOptional<Type.TArray<Type.TString>>;
                        history: Type.TOptional<Type.TLiteral<"write">>;
                        upload: Type.TOptional<Type.TObject<{
                            maxMb: Type.TInteger;
                        }>>;
                    }>;
                    extraPermissions: Type.TOptional<Type.TObject<{
                        location: Type.TOptional<Type.TLiteral<"read">>;
                    }>>;
                    engines: Type.TObject<{
                        voltgate: Type.TString;
                    }>;
                    /** Sprachen eines Sprachpakets (`locales` im Manifest) */
                    locales: Type.TArray<Type.TString>;
                    texts: Type.TRecord<"^.*$", Type.TObject<{
                        name: Type.TString;
                        description: Type.TString;
                        devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                            name: Type.TString;
                            description: Type.TOptional<Type.TString>;
                        }>>>;
                    }>>;
                    devices: Type.TOptional<Type.TArray<Type.TObject<{
                        type: Type.TString;
                        name: Type.TString;
                        description: Type.TOptional<Type.TString>;
                        recommended: Type.TOptional<Type.TBoolean>;
                        provides: Type.TArray<Type.TString>;
                    }>>>;
                    discovery: Type.TOptional<Type.TObject<{
                        mdns: Type.TOptional<Type.TArray<Type.TString>>;
                        extraMdns: Type.TOptional<Type.TArray<Type.TString>>;
                    }>>;
                }>;
                /** Tag der Veröffentlichung (Datum der Überschrift in RELEASES.md) */
                published: Type.TOptional<Type.TString>;
                /** Release-Hinweise als Klartext (Abschnitt der Version in RELEASES.md) */
                notes: Type.TOptional<Type.TString>;
            }>>;
            beta: Type.TOptional<Type.TObject<{
                version: Type.TString;
                /** Unveränderliches Release-Asset (ZIP) */
                url: Type.TString;
                sha256: Type.TString;
                manifest: Type.TObject<{
                    name: Type.TString;
                    description: Type.TString;
                    categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
                    dependencies: Type.TRecord<"^.*$", Type.TString>;
                    permissions: Type.TObject<{
                        network: Type.TOptional<Type.TArray<Type.TString>>;
                        history: Type.TOptional<Type.TLiteral<"write">>;
                        upload: Type.TOptional<Type.TObject<{
                            maxMb: Type.TInteger;
                        }>>;
                    }>;
                    extraPermissions: Type.TOptional<Type.TObject<{
                        location: Type.TOptional<Type.TLiteral<"read">>;
                    }>>;
                    engines: Type.TObject<{
                        voltgate: Type.TString;
                    }>;
                    /** Sprachen eines Sprachpakets (`locales` im Manifest) */
                    locales: Type.TArray<Type.TString>;
                    texts: Type.TRecord<"^.*$", Type.TObject<{
                        name: Type.TString;
                        description: Type.TString;
                        devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                            name: Type.TString;
                            description: Type.TOptional<Type.TString>;
                        }>>>;
                    }>>;
                    devices: Type.TOptional<Type.TArray<Type.TObject<{
                        type: Type.TString;
                        name: Type.TString;
                        description: Type.TOptional<Type.TString>;
                        recommended: Type.TOptional<Type.TBoolean>;
                        provides: Type.TArray<Type.TString>;
                    }>>>;
                    discovery: Type.TOptional<Type.TObject<{
                        mdns: Type.TOptional<Type.TArray<Type.TString>>;
                        extraMdns: Type.TOptional<Type.TArray<Type.TString>>;
                    }>>;
                }>;
                /** Tag der Veröffentlichung (Datum der Überschrift in RELEASES.md) */
                published: Type.TOptional<Type.TString>;
                /** Release-Hinweise als Klartext (Abschnitt der Version in RELEASES.md) */
                notes: Type.TOptional<Type.TString>;
            }>>;
        }>;
    }>>;
}>;
export type CatalogIndex = Static<typeof CatalogIndex>;

// ── schema/control-settings.d.ts ──
import type { SettingsSchema } from "./settings-schema.js";
/** Zustand eines Smart-Verbrauchers, wenn der Netzwert zu lange fehlt */
export declare const SAFE_STATES: readonly ["off", "on", "hold"];
export type SafeState = (typeof SAFE_STATES)[number];
/** Umgang mit einer Handschaltung am Gerät */
export declare const MANUAL_POLICIES: readonly ["expire", "keep", "ignore"];
export type ManualPolicy = (typeof MANUAL_POLICIES)[number];
/** Phasen der Wallbox: automatisch nach Überschuss oder fest */
export declare const PHASE_SWITCH: readonly ["auto", "1", "3"];
export type PhaseSwitch = (typeof PHASE_SWITCH)[number];
/** Uhrzeit `HH:MM` */
export declare const TIME_OF_DAY_PATTERN = "^([01][0-9]|2[0-3]):[0-5][0-9]$";
/**
 * Regelparameter eines Verbrauchers. Defaults: Sonnenanteil 100 %, Einschalten nach 60 s,
 * zusätzlicher Netzbezug 0 W, Ausschalten nach 180 s, keine Mindestlauf- und Sperrzeit,
 * sicherer Zustand „aus“, Handschaltung bis 00:00 (Wallbox: behalten), Phasen automatisch mit
 * 5 min Verzögerung. `nominalPower` fehlt, bis sie eingetragen oder im Betrieb gelernt ist;
 * `onManual` fehlt, bis es gesetzt ist (Default je Art, siehe `defaultManualPolicy`).
 */
export declare const CONSUMER_SETTINGS_SCHEMA: SettingsSchema;
/** Default von `onManual`: Wallboxen behalten die Handschaltung, alle anderen bis `expireAt` */
export declare function defaultManualPolicy(kind: "switch" | "charger" | "meter"): ManualPolicy;
/**
 * Globale Regelung: Takt 10 s, `dryRun` bei Neuinstallation an, Reserve 100 W, letzte
 * Entscheidung bis 60 s nach dem letzten guten Netzwert
 */
export declare const CONTROL_SETTINGS_SCHEMA: SettingsSchema;
/** Unterhalb dieses SoC hat die Batterie Vorrang (Settings des Speicher-Knotens) */
export declare const PRIORITY_UNTIL_SOC_DEFAULT = 50;
/** Reserve eines Speichers [%], wenn weder das Feld noch das Gerät (`battery@1/reserveSoc`) sie nennt */
export declare const RESERVE_SOC_DEFAULT = 10;
/** Ladeleistung aus dem Netz [W], bis eine Strategie sie gelernt hat */
export declare const CHARGE_POWER_DEFAULT = 3000;
/** Phasen eines Speichers ohne Feld und ohne `battery@1/phases`: vorsichtig auf einer (→ ADR-015) */
export declare const DEFAULT_STORAGE_PHASES = 1;
/** Auswahl im Feld „Phasen“ eines Speichers */
export declare const STORAGE_PHASES: readonly ["1", "3"];
/**
 * Settings eines Speichers (`StorageSettings`): Vorrang bis Ladestand und „Halten, solange läuft“
 * (→ ADR-039), Kapazität, Reserve, „Reserve aus dem Netz halten“ (→ ADR-015), Ladeleistung aus dem
 * Netz und Phasen (leer = Wert vom Gerät bzw. Default). Quelle für die Prüfung im Core und das Formular
 * der Karte „Regelung“.
 */
export declare const STORAGE_SETTINGS_SCHEMA: SettingsSchema;
/** Nennspannung für die Umrechnung von Strom in Leistung */
export declare const NOMINAL_VOLTAGE = 230;
/** Wallbox ohne `charger.phases@1`: Core und Strategien rechnen mit 3 Phasen */
export declare const DEFAULT_CHARGER_PHASES = 3;

// ── schema/control.d.ts ──
import Type, { type Static } from "typebox";
export declare const ConsumerMode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
export type ConsumerMode = Static<typeof ConsumerMode>;
/** Art aus der Capability des Knotens; `meter` wird nur gemessen, nicht geregelt */
export declare const ConsumerKind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
export type ConsumerKind = Static<typeof ConsumerKind>;
/** Begründung als i18n-Schlüssel mit Parametern, z. B. `core.reason.surplus` */
export declare const Reason: Type.TObject<{
    key: Type.TString;
    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
}>;
export type Reason = Static<typeof Reason>;
/** Ziel eines Verbrauchers im Zyklus; `value` ist der Ladestrom [A], `phases` die Phasen einer Wallbox */
export declare const Decision: Type.TObject<{
    consumer: Type.TString;
    action: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
    value: Type.TOptional<Type.TNumber>;
    phases: Type.TOptional<Type.TUnion<[Type.TLiteral<1>, Type.TLiteral<3>]>>;
    changed: Type.TBoolean;
    reason: Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>;
}>;
export type Decision = Static<typeof Decision>;
export declare const BatteryMode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
export type BatteryMode = Static<typeof BatteryMode>;
export declare const DirectiveKind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
export type DirectiveKind = Static<typeof DirectiveKind>;
/**
 * Vorgabe einer Strategie für einen Knoten: `force-on`/`force-off` für Verbraucher, `min-power` (W)
 * für Wallboxen, `battery-mode` für Speicher mit `battery.control@1`. `until` [ms]:
 * voraussichtliches Ende für die Anzeige; gilt nur im gelieferten Zyklus
 */
export declare const Directive: Type.TObject<{
    target: Type.TString;
    kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
    value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
    until: Type.TNumber;
    reason: Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>;
}>;
export type Directive = Static<typeof Directive>;
/** Gültige, wirksame Vorgabe mit Herkunft (Addon, Strategie und deren Name) */
export declare const AppliedDirective: Type.TObject<{
    addon: Type.TString;
    strategy: Type.TString;
    name: Type.TString;
    target: Type.TString;
    kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
    value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
    until: Type.TNumber;
    reason: Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>;
}>;
export type AppliedDirective = Static<typeof AppliedDirective>;
/** Modus eines Speichers im Zyklus (nur Speicher, die Ziel einer Strategie sind) */
export declare const BatteryDecision: Type.TObject<{
    storage: Type.TString;
    mode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
    changed: Type.TBoolean;
    reason: Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>;
}>;
export type BatteryDecision = Static<typeof BatteryDecision>;
export declare const CycleInputs: Type.TObject<{
    grid: Type.TUnion<[Type.TNumber, Type.TNull]>;
    pv: Type.TUnion<[Type.TNumber, Type.TNull]>;
    battery: Type.TUnion<[Type.TObject<{
        power: Type.TNumber;
        soc: Type.TNumber;
        priorityUntilSoc: Type.TNumber;
    }>, Type.TNull]>;
    reserve: Type.TNumber;
    available: Type.TUnion<[Type.TNumber, Type.TNull]>;
}>;
export type CycleInputs = Static<typeof CycleInputs>;
/** Eintrag im Entscheidungs-Log; gleiche Folgezyklen fasst `repeats` bis `until` zusammen */
export declare const DecisionEntry: Type.TObject<{
    cycle: Type.TInteger;
    ts: Type.TNumber;
    until: Type.TNumber;
    repeats: Type.TInteger;
    dryRun: Type.TBoolean;
    inputs: Type.TObject<{
        grid: Type.TUnion<[Type.TNumber, Type.TNull]>;
        pv: Type.TUnion<[Type.TNumber, Type.TNull]>;
        battery: Type.TUnion<[Type.TObject<{
            power: Type.TNumber;
            soc: Type.TNumber;
            priorityUntilSoc: Type.TNumber;
        }>, Type.TNull]>;
        reserve: Type.TNumber;
        available: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>;
    directives: Type.TArray<Type.TObject<{
        addon: Type.TString;
        strategy: Type.TString;
        name: Type.TString;
        target: Type.TString;
        kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
        value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
        until: Type.TNumber;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>>;
    decisions: Type.TArray<Type.TObject<{
        consumer: Type.TString;
        action: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
        value: Type.TOptional<Type.TNumber>;
        phases: Type.TOptional<Type.TUnion<[Type.TLiteral<1>, Type.TLiteral<3>]>>;
        changed: Type.TBoolean;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>>;
    batteries: Type.TArray<Type.TObject<{
        storage: Type.TString;
        mode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
        changed: Type.TBoolean;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>>;
}>;
export type DecisionEntry = Static<typeof DecisionEntry>;
export declare const DecisionList: Type.TObject<{
    entries: Type.TArray<Type.TObject<{
        cycle: Type.TInteger;
        ts: Type.TNumber;
        until: Type.TNumber;
        repeats: Type.TInteger;
        dryRun: Type.TBoolean;
        inputs: Type.TObject<{
            grid: Type.TUnion<[Type.TNumber, Type.TNull]>;
            pv: Type.TUnion<[Type.TNumber, Type.TNull]>;
            battery: Type.TUnion<[Type.TObject<{
                power: Type.TNumber;
                soc: Type.TNumber;
                priorityUntilSoc: Type.TNumber;
            }>, Type.TNull]>;
            reserve: Type.TNumber;
            available: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>;
        directives: Type.TArray<Type.TObject<{
            addon: Type.TString;
            strategy: Type.TString;
            name: Type.TString;
            target: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
            value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
            until: Type.TNumber;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
        decisions: Type.TArray<Type.TObject<{
            consumer: Type.TString;
            action: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
            value: Type.TOptional<Type.TNumber>;
            phases: Type.TOptional<Type.TUnion<[Type.TLiteral<1>, Type.TLiteral<3>]>>;
            changed: Type.TBoolean;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
        batteries: Type.TArray<Type.TObject<{
            storage: Type.TString;
            mode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
            changed: Type.TBoolean;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>>;
    }>>;
}>;
export type DecisionList = Static<typeof DecisionList>;
export declare const DecisionQuery: Type.TObject<{
    since: Type.TOptional<Type.TNumber>;
    consumer: Type.TOptional<Type.TString>;
}>;
export type DecisionQuery = Static<typeof DecisionQuery>;
/** Globale Settings (siehe `CONTROL_SETTINGS_SCHEMA`) */
export declare const ControlSettings: Type.TObject<{
    cycleInterval: Type.TNumber;
    dryRun: Type.TBoolean;
    reserve: Type.TNumber;
    holdAfterStale: Type.TNumber;
}>;
export type ControlSettings = Static<typeof ControlSettings>;
export declare const ControlSettingsBody: Type.TObject<{
    cycleInterval: Type.TOptional<Type.TNumber>;
    dryRun: Type.TOptional<Type.TBoolean>;
    reserve: Type.TOptional<Type.TNumber>;
    holdAfterStale: Type.TOptional<Type.TNumber>;
}>;
export type ControlSettingsBody = Static<typeof ControlSettingsBody>;
/** Handschaltung am Gerät: Modus bis `until` (ms) bzw. ohne Ende (`null`, `keep`) */
export declare const ManualOverride: Type.TObject<{
    mode: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
    since: Type.TNumber;
    until: Type.TUnion<[Type.TNumber, Type.TNull]>;
    current: Type.TOptional<Type.TNumber>;
}>;
export type ManualOverride = Static<typeof ManualOverride>;
/** Einschaltschwelle bei PV-Überschuss wie in der Regelung (`need × sunShare`) */
export declare const OutlookThreshold: Type.TObject<{
    watts: Type.TUnion<[Type.TNumber, Type.TNull]>;
    need: Type.TUnion<[Type.TNumber, Type.TNull]>;
    sunShare: Type.TNumber;
    basis: Type.TUnion<[Type.TLiteral<"charger">, Type.TLiteral<"nominal">, Type.TLiteral<"learned">, Type.TNull]>;
}>;
export type OutlookThreshold = Static<typeof OutlookThreshold>;
/** Zustand eines Verbrauchers für Liste, Karte und Detail */
export declare const ConsumerStatus: Type.TObject<{
    id: Type.TString;
    name: Type.TString;
    kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
    device: Type.TUnion<[Type.TString, Type.TNull]>;
    priority: Type.TInteger;
    mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
    on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
    power: Type.TUnion<[Type.TNumber, Type.TNull]>;
    quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
    current: Type.TUnion<[Type.TNumber, Type.TNull]>;
    learnedPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
    sessionEnergy: Type.TNumber;
    reason: Type.TUnion<[Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>, Type.TNull]>;
    reachable: Type.TBoolean;
    manual: Type.TUnion<[Type.TObject<{
        mode: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
        since: Type.TNumber;
        until: Type.TUnion<[Type.TNumber, Type.TNull]>;
        current: Type.TOptional<Type.TNumber>;
    }>, Type.TNull]>;
    circuits: Type.TArray<Type.TString>;
    directive: Type.TUnion<[Type.TObject<{
        addon: Type.TString;
        strategy: Type.TString;
        name: Type.TString;
        target: Type.TString;
        kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
        value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
        until: Type.TNumber;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>, Type.TNull]>;
    threshold: Type.TUnion<[Type.TObject<{
        watts: Type.TUnion<[Type.TNumber, Type.TNull]>;
        need: Type.TUnion<[Type.TNumber, Type.TNull]>;
        sunShare: Type.TNumber;
        basis: Type.TUnion<[Type.TLiteral<"charger">, Type.TLiteral<"nominal">, Type.TLiteral<"learned">, Type.TNull]>;
    }>, Type.TNull]>;
}>;
export type ConsumerStatus = Static<typeof ConsumerStatus>;
export declare const ConsumerList: Type.TObject<{
    dryRun: Type.TBoolean;
    consumers: Type.TArray<Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
        device: Type.TUnion<[Type.TString, Type.TNull]>;
        priority: Type.TInteger;
        mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
        on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
        power: Type.TUnion<[Type.TNumber, Type.TNull]>;
        quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
        current: Type.TUnion<[Type.TNumber, Type.TNull]>;
        learnedPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
        sessionEnergy: Type.TNumber;
        reason: Type.TUnion<[Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>, Type.TNull]>;
        reachable: Type.TBoolean;
        manual: Type.TUnion<[Type.TObject<{
            mode: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
            since: Type.TNumber;
            until: Type.TUnion<[Type.TNumber, Type.TNull]>;
            current: Type.TOptional<Type.TNumber>;
        }>, Type.TNull]>;
        circuits: Type.TArray<Type.TString>;
        directive: Type.TUnion<[Type.TObject<{
            addon: Type.TString;
            strategy: Type.TString;
            name: Type.TString;
            target: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
            value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
            until: Type.TNumber;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>, Type.TNull]>;
        threshold: Type.TUnion<[Type.TObject<{
            watts: Type.TUnion<[Type.TNumber, Type.TNull]>;
            need: Type.TUnion<[Type.TNumber, Type.TNull]>;
            sunShare: Type.TNumber;
            basis: Type.TUnion<[Type.TLiteral<"charger">, Type.TLiteral<"nominal">, Type.TLiteral<"learned">, Type.TNull]>;
        }>, Type.TNull]>;
    }>>;
}>;
export type ConsumerList = Static<typeof ConsumerList>;
export declare const ConsumerDetail: Type.TObject<{
    consumer: Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
        device: Type.TUnion<[Type.TString, Type.TNull]>;
        priority: Type.TInteger;
        mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
        on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
        power: Type.TUnion<[Type.TNumber, Type.TNull]>;
        quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
        current: Type.TUnion<[Type.TNumber, Type.TNull]>;
        learnedPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
        sessionEnergy: Type.TNumber;
        reason: Type.TUnion<[Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>, Type.TNull]>;
        reachable: Type.TBoolean;
        manual: Type.TUnion<[Type.TObject<{
            mode: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
            since: Type.TNumber;
            until: Type.TUnion<[Type.TNumber, Type.TNull]>;
            current: Type.TOptional<Type.TNumber>;
        }>, Type.TNull]>;
        circuits: Type.TArray<Type.TString>;
        directive: Type.TUnion<[Type.TObject<{
            addon: Type.TString;
            strategy: Type.TString;
            name: Type.TString;
            target: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
            value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
            until: Type.TNumber;
            reason: Type.TObject<{
                key: Type.TString;
                params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
            }>;
        }>, Type.TNull]>;
        threshold: Type.TUnion<[Type.TObject<{
            watts: Type.TUnion<[Type.TNumber, Type.TNull]>;
            need: Type.TUnion<[Type.TNumber, Type.TNull]>;
            sunShare: Type.TNumber;
            basis: Type.TUnion<[Type.TLiteral<"charger">, Type.TLiteral<"nominal">, Type.TLiteral<"learned">, Type.TNull]>;
        }>, Type.TNull]>;
    }>;
    settings: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
}>;
export type ConsumerDetail = Static<typeof ConsumerDetail>;
export declare const ConsumerParams: Type.TObject<{
    id: Type.TString;
}>;
export declare const ConsumerModeBody: Type.TObject<{
    mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
}>;
export type ConsumerModeBody = Static<typeof ConsumerModeBody>;
export declare const ConsumerSettingsBody: Type.TObject<{
    settings: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
}>;
export type ConsumerSettingsBody = Static<typeof ConsumerSettingsBody>;
export declare const ConsumerOrderBody: Type.TObject<{
    order: Type.TArray<Type.TString>;
}>;
export type ConsumerOrderBody = Static<typeof ConsumerOrderBody>;
/** Zusammenfassung eines Zyklus (WS `control`) */
/** Auslastung eines Knotens mit Grenze (Netzanschluss oder Stromkreis) im letzten Zyklus */
export declare const LimitLoad: Type.TObject<{
    node: Type.TString;
    maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
    maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
    w: Type.TNumber;
    a: Type.TNumber;
    currents: Type.TUnion<[Type.TArray<Type.TNumber>, Type.TNull]>;
    estimated: Type.TBoolean;
    limiting: Type.TBoolean;
}>;
export type LimitLoad = Static<typeof LimitLoad>;
export declare const ControlSummary: Type.TObject<{
    cycle: Type.TInteger;
    ts: Type.TNumber;
    dryRun: Type.TBoolean;
    inputs: Type.TObject<{
        grid: Type.TUnion<[Type.TNumber, Type.TNull]>;
        pv: Type.TUnion<[Type.TNumber, Type.TNull]>;
        battery: Type.TUnion<[Type.TObject<{
            power: Type.TNumber;
            soc: Type.TNumber;
            priorityUntilSoc: Type.TNumber;
        }>, Type.TNull]>;
        reserve: Type.TNumber;
        available: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>;
    decisions: Type.TArray<Type.TObject<{
        consumer: Type.TString;
        action: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
        value: Type.TOptional<Type.TNumber>;
        phases: Type.TOptional<Type.TUnion<[Type.TLiteral<1>, Type.TLiteral<3>]>>;
        changed: Type.TBoolean;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>>;
    directives: Type.TArray<Type.TObject<{
        addon: Type.TString;
        strategy: Type.TString;
        name: Type.TString;
        target: Type.TString;
        kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
        value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
        until: Type.TNumber;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>>;
    batteries: Type.TArray<Type.TObject<{
        storage: Type.TString;
        mode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
        changed: Type.TBoolean;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>>;
    pause: Type.TUnion<[Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>, Type.TNull]>;
    limits: Type.TArray<Type.TObject<{
        node: Type.TString;
        maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
        maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
        w: Type.TNumber;
        a: Type.TNumber;
        currents: Type.TUnion<[Type.TArray<Type.TNumber>, Type.TNull]>;
        estimated: Type.TBoolean;
        limiting: Type.TBoolean;
    }>>;
}>;
export type ControlSummary = Static<typeof ControlSummary>;
/** Schattenbetrieb für die Hinweis-Karte der Übersicht (`GET /api/v1/control/shadow`) */
export declare const ShadowStatus: Type.TObject<{
    dryRun: Type.TBoolean;
    since: Type.TUnion<[Type.TNumber, Type.TNull]>;
    endedAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
    days: Type.TInteger;
    decisions: Type.TInteger;
    guide: Type.TString;
}>;
export type ShadowStatus = Static<typeof ShadowStatus>;
/** Zustand des Regelzyklus für Health */
export declare const CycleHealth: Type.TObject<{
    lastAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
    durationMs: Type.TUnion<[Type.TNumber, Type.TNull]>;
    skipped: Type.TInteger;
    count: Type.TInteger;
}>;
export type CycleHealth = Static<typeof CycleHealth>;

// ── schema/core-capabilities.d.ts ──
import type { CapabilityDef } from "./capabilities.js";
export declare const CORE_CAPABILITIES: readonly CapabilityDef[];

// ── schema/discovery.d.ts ──
import Type, { type Static } from "typebox";
/** Dienst aus mDNS, wie ihn der Core an `discover.identify` übergibt */
export declare const MdnsService: Type.TObject<{
    /** Instanzname, z. B. `shellyplugsg3-a1b2c3` */
    name: Type.TString;
    /** Service-Typ wie im Manifest, z. B. `_shelly._tcp` */
    type: Type.TString;
    /** Hostname aus dem SRV-Eintrag */
    host: Type.TString;
    addresses: Type.TArray<Type.TString>;
    port: Type.TInteger;
    txt: Type.TRecord<"^.*$", Type.TString>;
}>;
export type MdnsService = Static<typeof MdnsService>;
/**
 * Vom Addon erkanntes Gerät. `config` füllt den Dialog „Gerät hinzufügen“ vor; `host` und `mac`
 * erkennen bereits angelegte Geräte. `details` (z. B. Modell, Firmware) zeigt die Inbox an.
 */
export declare const DiscoveredDevice: Type.TObject<{
    type: Type.TString;
    name: Type.TString;
    host: Type.TString;
    mac: Type.TOptional<Type.TString>;
    config: Type.TRecord<"^.*$", Type.TUnknown>;
    details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>>;
}>;
export type DiscoveredDevice = Static<typeof DiscoveredDevice>;
export declare const IdentifyResult: Type.TObject<{
    device: Type.TUnion<[Type.TObject<{
        type: Type.TString;
        name: Type.TString;
        host: Type.TString;
        mac: Type.TOptional<Type.TString>;
        config: Type.TRecord<"^.*$", Type.TUnknown>;
        details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>>;
    }>, Type.TNull]>;
}>;
export type IdentifyResult = Static<typeof IdentifyResult>;
export declare const ScanResult: Type.TObject<{
    devices: Type.TArray<Type.TObject<{
        type: Type.TString;
        name: Type.TString;
        host: Type.TString;
        mac: Type.TOptional<Type.TString>;
        config: Type.TRecord<"^.*$", Type.TUnknown>;
        details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>>;
    }>>;
}>;
export type ScanResult = Static<typeof ScanResult>;
/** mDNS-Dienst, aus dem ein Eintrag stammt: Service-Typ und Instanzname */
export declare const DiscoveryServiceRef: Type.TObject<{
    type: Type.TString;
    name: Type.TString;
}>;
export type DiscoveryServiceRef = Static<typeof DiscoveryServiceRef>;
/**
 * Eintrag der Inbox; `id` bleibt für dasselbe Gerät gleich (auch nach einem Neustart). `service`
 * fehlt bei Einträgen aus `discover.scan`.
 */
export declare const DiscoveryEntry: Type.TObject<{
    details: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>;
    service: Type.TOptional<Type.TObject<{
        type: Type.TString;
        name: Type.TString;
    }>>;
    type: Type.TString;
    name: Type.TString;
    host: Type.TString;
    mac: Type.TOptional<Type.TString>;
    config: Type.TRecord<"^.*$", Type.TUnknown>;
    id: Type.TString;
    addon: Type.TString;
    found: Type.TNumber;
}>;
export type DiscoveryEntry = Static<typeof DiscoveryEntry>;
/**
 * mDNS-Treffer für ein Addon, das nicht läuft: `install` (aus einem Katalog) bzw. `enable`
 * (installiert, inaktiv). `texts` sind Name und Beschreibung des Addons aus dem Katalog (bei
 * `enable` leer, die Texte des installierten Addons kennt die Shell). Die `id` entsteht aus Addon,
 * Service-Typ und Dienstname.
 */
export declare const DiscoverySuggestion: Type.TObject<{
    id: Type.TString;
    addon: Type.TString;
    action: Type.TUnion<[Type.TLiteral<"install">, Type.TLiteral<"enable">]>;
    catalog: Type.TUnion<[Type.TString, Type.TNull]>;
    tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
    name: Type.TString;
    texts: Type.TRecord<"^.*$", Type.TObject<{
        name: Type.TString;
        description: Type.TString;
        devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
            name: Type.TString;
            description: Type.TOptional<Type.TString>;
        }>>>;
    }>>;
    service: Type.TObject<{
        host: Type.TString;
        addresses: Type.TArray<Type.TString>;
        type: Type.TString;
        name: Type.TString;
    }>;
    found: Type.TNumber;
}>;
export type DiscoverySuggestion = Static<typeof DiscoverySuggestion>;
/** Inbox ohne bekannte und ignorierte Geräte; `lastScan` ist das Ende der letzten Suche */
export declare const DiscoveryList: Type.TObject<{
    entries: Type.TArray<Type.TObject<{
        details: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>;
        service: Type.TOptional<Type.TObject<{
            type: Type.TString;
            name: Type.TString;
        }>>;
        type: Type.TString;
        name: Type.TString;
        host: Type.TString;
        mac: Type.TOptional<Type.TString>;
        config: Type.TRecord<"^.*$", Type.TUnknown>;
        id: Type.TString;
        addon: Type.TString;
        found: Type.TNumber;
    }>>;
    suggestions: Type.TArray<Type.TObject<{
        id: Type.TString;
        addon: Type.TString;
        action: Type.TUnion<[Type.TLiteral<"install">, Type.TLiteral<"enable">]>;
        catalog: Type.TUnion<[Type.TString, Type.TNull]>;
        tier: Type.TUnion<[Type.TLiteral<"official">, Type.TLiteral<"community">, Type.TLiteral<"third-party">, Type.TLiteral<"local">]>;
        name: Type.TString;
        texts: Type.TRecord<"^.*$", Type.TObject<{
            name: Type.TString;
            description: Type.TString;
            devices: Type.TOptional<Type.TRecord<"^.*$", Type.TObject<{
                name: Type.TString;
                description: Type.TOptional<Type.TString>;
            }>>>;
        }>>;
        service: Type.TObject<{
            host: Type.TString;
            addresses: Type.TArray<Type.TString>;
            type: Type.TString;
            name: Type.TString;
        }>;
        found: Type.TNumber;
    }>>;
    scanning: Type.TBoolean;
    lastScan: Type.TUnion<[Type.TNumber, Type.TNull]>;
}>;
export type DiscoveryList = Static<typeof DiscoveryList>;
export declare const DiscoveryParams: Type.TObject<{
    id: Type.TString;
}>;

// ── schema/events.d.ts ──
import Type, { type Static } from "typebox";
/** Ereignisse des Cores (Quelle `core`) */
export declare const CORE_EVENTS: readonly ["session.started", "session.ended", "consumer.started", "consumer.finished", "device.unreachable", "control.paused", "update.available", "addon.failed"];
export type CoreEventName = (typeof CORE_EVENTS)[number];
/** Name: Core-Ereignis bzw. `<addon-id>.<name>` (z. B. `strategy-plan.plan.missed`) */
export declare const EVENT_NAME_PATTERN = "^[a-z0-9][a-z0-9-]*(\\.[a-z0-9][a-zA-Z0-9-]*)+$";
export declare const EventName: Type.TString;
/** Muster für Abonnements: Name, `<präfix>.*` oder `*` */
export declare const EventPattern: Type.TString;
/** Ereignis mit übersetzbarem Text (Titel) und Daten für Webhooks */
export declare const VoltgateEvent: Type.TObject<{
    event: Type.TString;
    /** `core` oder die Addon-id */
    source: Type.TString;
    ts: Type.TNumber;
    text: Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>;
    data: Type.TRecord<"^.*$", Type.TUnknown>;
    /** Betroffene Geräte (IDs) */
    assets: Type.TOptional<Type.TArray<Type.TString>>;
    /**
     * Nach den Regeln der Geräte zustellen (`true`) oder nicht (`false`); fehlt bei allgemeinen
     * Ereignissen, für die es keine Regel je Gerät gibt
     */
    notify: Type.TOptional<Type.TBoolean>;
}>;
export type VoltgateEvent = Static<typeof VoltgateEvent>;
export declare const EventEmit: Type.TObject<{
    /** Ohne Präfix; der Core setzt `<addon-id>.` davor */
    name: Type.TString;
    text: Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>;
    data: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    /** Betroffene Geräte (IDs); unbekannte lässt der Core weg */
    assets: Type.TOptional<Type.TArray<Type.TString>>;
}>;
export type EventEmit = Static<typeof EventEmit>;

// ── schema/history.d.ts ──
import Type, { type Static } from "typebox";
/** Schlüssel einer Messreihe: Knoten plus Größe, z. B. `grid.power` oder `consumer:wallbox.power` */
export declare const HISTORY_KEY_PATTERN = "^(grid|pv|battery|home|consumer:[a-z0-9][a-z0-9-]{0,62})\\.(power|soc)$";
export declare const HistoryKey: Type.TString;
/** Tag `YYYY-MM-DD` in der Zeitzone des Systems */
export declare const DAY_PATTERN = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";
export declare const Day: Type.TString;
export declare const HistoryLiveQuery: Type.TObject<{
    key: Type.TString;
    since: Type.TOptional<Type.TNumber>;
}>;
export type HistoryLiveQuery = Static<typeof HistoryLiveQuery>;
export declare const LivePoint: Type.TObject<{
    ts: Type.TNumber;
    value: Type.TNumber;
}>;
export type LivePoint = Static<typeof LivePoint>;
/** Rohwerte der letzten 24 h aus dem RAM */
export declare const HistoryLive: Type.TObject<{
    series: Type.TArray<Type.TObject<{
        key: Type.TString;
        points: Type.TArray<Type.TObject<{
            ts: Type.TNumber;
            value: Type.TNumber;
        }>>;
    }>>;
}>;
export type HistoryLive = Static<typeof HistoryLive>;
export declare const RESOLUTIONS: readonly ["1m", "15m", "1d"];
export type Resolution = (typeof RESOLUTIONS)[number];
export declare const SeriesQuery: Type.TObject<{
    key: Type.TString;
    from: Type.TNumber;
    to: Type.TNumber;
    resolution: Type.TUnion<[Type.TLiteral<"1m">, Type.TLiteral<"15m">, Type.TLiteral<"1d">]>;
}>;
export type SeriesQuery = Static<typeof SeriesQuery>;
/** Abfrage eines Addons (`history.query`): nur aggregierte Reihen, höchstens 31 Tage */
export declare const ADDON_HISTORY_MAX_DAYS = 31;
export declare const AddonHistoryQuery: Type.TObject<{
    key: Type.TString;
    from: Type.TNumber;
    to: Type.TNumber;
    resolution: Type.TUnion<[Type.TLiteral<"15m">, Type.TLiteral<"1d">]>;
}>;
export type AddonHistoryQuery = Static<typeof AddonHistoryQuery>;
/** Punkt einer Messreihe: Mittelwert, Extremwerte (1m) und Energie (15m netto, 1d Bezug − Abgabe) */
export declare const SeriesPoint: Type.TObject<{
    ts: Type.TNumber;
    avg: Type.TUnion<[Type.TNumber, Type.TNull]>;
    min: Type.TUnion<[Type.TNumber, Type.TNull]>;
    max: Type.TUnion<[Type.TNumber, Type.TNull]>;
    energy: Type.TUnion<[Type.TNumber, Type.TNull]>;
}>;
export type SeriesPoint = Static<typeof SeriesPoint>;
export declare const HistorySeries: Type.TObject<{
    resolution: Type.TString;
    series: Type.TArray<Type.TObject<{
        key: Type.TString;
        points: Type.TArray<Type.TObject<{
            ts: Type.TNumber;
            avg: Type.TUnion<[Type.TNumber, Type.TNull]>;
            min: Type.TUnion<[Type.TNumber, Type.TNull]>;
            max: Type.TUnion<[Type.TNumber, Type.TNull]>;
            energy: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>>;
    }>>;
}>;
export type HistorySeries = Static<typeof HistorySeries>;
export declare const PERIODS: readonly ["day", "week", "month", "year"];
export type Period = (typeof PERIODS)[number];
export declare const EnergyQuery: Type.TObject<{
    period: Type.TUnion<[Type.TLiteral<"day">, Type.TLiteral<"week">, Type.TLiteral<"month">, Type.TLiteral<"year">]>;
    date: Type.TOptional<Type.TString>;
}>;
export type EnergyQuery = Static<typeof EnergyQuery>;
/** Energie eines Abschnitts in Wh; Kosten in der Währung des Tarifs, sonst `null` */
export declare const EnergyTotals: Type.TObject<{
    gridImport: Type.TNumber;
    gridExport: Type.TNumber;
    pv: Type.TNumber;
    batteryCharge: Type.TNumber;
    batteryDischarge: Type.TNumber;
    consumption: Type.TNumber;
    consumers: Type.TRecord<"^.*$", Type.TNumber>;
    cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
    earnings: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
}>;
export type EnergyTotals = Static<typeof EnergyTotals>;
export declare const EnergyBucket: Type.TObject<{
    gridImport: Type.TNumber;
    gridExport: Type.TNumber;
    pv: Type.TNumber;
    batteryCharge: Type.TNumber;
    batteryDischarge: Type.TNumber;
    consumption: Type.TNumber;
    consumers: Type.TRecord<"^.*$", Type.TNumber>;
    cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
    earnings: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
    start: Type.TNumber;
    label: Type.TString;
}>;
export type EnergyBucket = Static<typeof EnergyBucket>;
export declare const EnergyReport: Type.TObject<{
    period: Type.TString;
    date: Type.TString;
    from: Type.TNumber;
    to: Type.TNumber;
    timezone: Type.TString;
    currency: Type.TUnion<[Type.TString, Type.TNull]>;
    buckets: Type.TArray<Type.TObject<{
        gridImport: Type.TNumber;
        gridExport: Type.TNumber;
        pv: Type.TNumber;
        batteryCharge: Type.TNumber;
        batteryDischarge: Type.TNumber;
        consumption: Type.TNumber;
        consumers: Type.TRecord<"^.*$", Type.TNumber>;
        cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
        earnings: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
        start: Type.TNumber;
        label: Type.TString;
    }>>;
    totals: Type.TObject<{
        gridImport: Type.TNumber;
        gridExport: Type.TNumber;
        pv: Type.TNumber;
        batteryCharge: Type.TNumber;
        batteryDischarge: Type.TNumber;
        consumption: Type.TNumber;
        consumers: Type.TRecord<"^.*$", Type.TNumber>;
        cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
        earnings: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
    }>;
    autarky: Type.TUnion<[Type.TNumber, Type.TNull]>;
    selfConsumption: Type.TUnion<[Type.TNumber, Type.TNull]>;
}>;
export type EnergyReport = Static<typeof EnergyReport>;
export declare const SessionQuery: Type.TObject<{
    consumer: Type.TOptional<Type.TString>;
    from: Type.TOptional<Type.TNumber>;
    to: Type.TOptional<Type.TNumber>;
}>;
export type SessionQuery = Static<typeof SessionQuery>;
/** Sitzung eines Verbrauchers: Einschalten bis Ausschalten bzw. Anstecken bis Abstecken */
export declare const ConsumerSession: Type.TObject<{
    id: Type.TString;
    consumer: Type.TString;
    name: Type.TString;
    kind: Type.TString;
    start: Type.TNumber;
    end: Type.TUnion<[Type.TNumber, Type.TNull]>;
    duration: Type.TNumber;
    energy: Type.TNumber;
    solarShare: Type.TUnion<[Type.TNumber, Type.TNull]>;
    cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
    avgPrice: Type.TUnion<[Type.TNumber, Type.TNull]>;
}>;
export type ConsumerSession = Static<typeof ConsumerSession>;
export declare const SessionList: Type.TObject<{
    currency: Type.TUnion<[Type.TString, Type.TNull]>;
    sessions: Type.TArray<Type.TObject<{
        id: Type.TString;
        consumer: Type.TString;
        name: Type.TString;
        kind: Type.TString;
        start: Type.TNumber;
        end: Type.TUnion<[Type.TNumber, Type.TNull]>;
        duration: Type.TNumber;
        energy: Type.TNumber;
        solarShare: Type.TUnion<[Type.TNumber, Type.TNull]>;
        cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
        avgPrice: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>>;
}>;
export type SessionList = Static<typeof SessionList>;
/** Schlüssel, in die ein Import schreiben darf (nur Leistung, Energie daraus) */
export declare const IMPORT_KEY_PATTERN = "^(grid|pv|battery|home|consumer:[a-z0-9][a-z0-9-]{0,62})\\.power$";
/** Höchstzahl an Zeilen pro Art in einem Aufruf von `history.import` (ein Block, eine Transaktion) */
export declare const HISTORY_IMPORT_MAX_ROWS = 5000;
/** Länge eines 15-Minuten-Intervalls [ms] */
export declare const QUARTER_MS = 900000;
/** 15-Minuten-Energie: `ts` auf eine Viertelstunde ausgerichtet, Energie netto (Vorzeichen wie Leistung) */
export declare const ImportQuarter: Type.TObject<{
    key: Type.TString;
    ts: Type.TInteger;
    energy: Type.TNumber;
}>;
export type ImportQuarter = Static<typeof ImportQuarter>;
/** Tagesenergie in der Zeitzone des Systems */
export declare const ImportDay: Type.TObject<{
    key: Type.TString;
    day: Type.TString;
    importWh: Type.TNumber;
    exportWh: Type.TNumber;
    cost: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
}>;
export type ImportDay = Static<typeof ImportDay>;
/** Abgeschlossene Sitzung eines Verbrauchers; `id` ist eindeutig im Addon (der Core setzt `<addon-id>:` davor) */
export declare const ImportSession: Type.TObject<{
    id: Type.TString;
    consumer: Type.TString;
    start: Type.TNumber;
    end: Type.TNumber;
    energy: Type.TNumber;
    solar: Type.TNumber;
    cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
}>;
export type ImportSession = Static<typeof ImportSession>;
/**
 * Ein Block für `history.import`; vorhandene Intervalle, Tage und Sitzungen bleiben unverändert. Ausnahme:
 * Ergeben die Viertelstunden eines Tags nach dem Import mehr als sein gespeicherter Wert, gilt der größere.
 * Der Core lässt eine Sitzung aus, wenn Sitzungen desselben Verbrauchers, die nicht von diesem Addon
 * stammen, mindestens die Hälfte ihrer Dauer abdecken.
 */
export declare const HistoryImport: Type.TObject<{
    quarters: Type.TOptional<Type.TArray<Type.TObject<{
        key: Type.TString;
        ts: Type.TInteger;
        energy: Type.TNumber;
    }>>>;
    days: Type.TOptional<Type.TArray<Type.TObject<{
        key: Type.TString;
        day: Type.TString;
        importWh: Type.TNumber;
        exportWh: Type.TNumber;
        cost: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
    }>>>;
    sessions: Type.TOptional<Type.TArray<Type.TObject<{
        id: Type.TString;
        consumer: Type.TString;
        start: Type.TNumber;
        end: Type.TNumber;
        energy: Type.TNumber;
        solar: Type.TNumber;
        cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>>>;
}>;
export type HistoryImport = Static<typeof HistoryImport>;
/** Geschrieben bzw. übersprungen, weil schon vorhanden (bei Sitzungen auch: schon aufgezeichnet) */
export declare const HistoryImportResult: Type.TObject<{
    written: Type.TObject<{
        quarters: Type.TInteger;
        days: Type.TInteger;
        sessions: Type.TInteger;
    }>;
    skipped: Type.TObject<{
        quarters: Type.TInteger;
        days: Type.TInteger;
        sessions: Type.TInteger;
    }>;
}>;
export type HistoryImportResult = Static<typeof HistoryImportResult>;

// ── schema/house.d.ts ──
import Type, { type Static } from "typebox";
import { CircuitSettings } from "./site.js";
/** Symbole für Räume; feste Auswahl aus `VIEW_ICON_NAMES` (einzige Stelle, Shell und Core lesen sie) */
export declare const ROOM_ICONS: readonly ["home", "bolt", "washer", "box", "dish", "lamp", "monitor", "door", "drop", "moon", "star", "car", "sun", "fan", "flame", "snow", "thermo", "stairs"];
export type RoomIcon = (typeof ROOM_ICONS)[number];
export declare const RoomIconName: Type.TEnum<["home", "bolt", "washer", "box", "dish", "lamp", "monitor", "door", "drop", "moon", "star", "car", "sun", "fan", "flame", "snow", "thermo", "stairs"]>;
/** Kennung einer Etage aus ihrer Ebene: `kg` (−1), `eg` (0), `og` (1), `og2` (2) … */
export declare const FloorId: Type.TString;
export declare const Floor: Type.TObject<{
    id: Type.TString;
    /** −1 = Keller, 0 = Erdgeschoss, 1 = Obergeschoss … */
    level: Type.TInteger;
    name: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type Floor = Static<typeof Floor>;
export declare const FloorList: Type.TObject<{
    floors: Type.TArray<Type.TObject<{
        id: Type.TString;
        /** −1 = Keller, 0 = Erdgeschoss, 1 = Obergeschoss … */
        level: Type.TInteger;
        name: Type.TUnion<[Type.TString, Type.TNull]>;
    }>>;
}>;
export type FloorList = Static<typeof FloorList>;
export declare const Room: Type.TObject<{
    id: Type.TString;
    name: Type.TString;
    floor: Type.TUnion<[Type.TString, Type.TNull]>;
    icon: Type.TString;
    sort: Type.TInteger;
}>;
export type Room = Static<typeof Room>;
export declare const Circuit: Type.TObject<{
    id: Type.TString;
    name: Type.TString;
    parent: Type.TUnion<[Type.TString, Type.TNull]>;
    maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
    maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
    meter: Type.TUnion<[Type.TString, Type.TNull]>;
    sort: Type.TInteger;
}>;
export type Circuit = Static<typeof Circuit>;
/** Grenzen des Netzanschlusses (Hauptsicherung) */
export declare const GridLimits: Type.TObject<{
    maxCurrent: Type.TOptional<Type.TNumber>;
    maxPower: Type.TOptional<Type.TNumber>;
}>;
export type GridLimits = CircuitSettings;
/** Vergütung des Netzbetreibers ab einem Tag; `from: null` = von Anfang an */
export declare const FeedInRate: Type.TObject<{
    from: Type.TUnion<[Type.TString, Type.TNull]>;
    price: Type.TNumber;
}>;
export type FeedInRate = Static<typeof FeedInRate>;
/** Alle Sätze; eine leere Liste heißt: keine Vergütung eingetragen */
export declare const FeedInBody: Type.TObject<{
    rates: Type.TArray<Type.TObject<{
        from: Type.TUnion<[Type.TString, Type.TNull]>;
        price: Type.TNumber;
    }>>;
}>;
export type FeedInBody = Static<typeof FeedInBody>;
export declare const HouseInfo: Type.TObject<{
    floors: Type.TArray<Type.TObject<{
        id: Type.TString;
        /** −1 = Keller, 0 = Erdgeschoss, 1 = Obergeschoss … */
        level: Type.TInteger;
        name: Type.TUnion<[Type.TString, Type.TNull]>;
    }>>;
    rooms: Type.TArray<Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        floor: Type.TUnion<[Type.TString, Type.TNull]>;
        icon: Type.TString;
        sort: Type.TInteger;
    }>>;
    circuits: Type.TArray<Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        parent: Type.TUnion<[Type.TString, Type.TNull]>;
        maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
        maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
        meter: Type.TUnion<[Type.TString, Type.TNull]>;
        sort: Type.TInteger;
    }>>;
    grid: Type.TObject<{
        maxCurrent: Type.TOptional<Type.TNumber>;
        maxPower: Type.TOptional<Type.TNumber>;
    }>;
    feedIn: Type.TOptional<Type.TArray<Type.TObject<{
        from: Type.TUnion<[Type.TString, Type.TNull]>;
        price: Type.TNumber;
    }>>>;
}>;
export type HouseInfo = Static<typeof HouseInfo>;
/** Anzahl der Etagen samt Keller; „unterste ist Keller“ = es gibt die Ebene −1 */
export declare const FloorsBody: Type.TObject<{
    count: Type.TInteger;
    basement: Type.TBoolean;
}>;
export type FloorsBody = Static<typeof FloorsBody>;
export declare const FloorNameBody: Type.TObject<{
    name: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type FloorNameBody = Static<typeof FloorNameBody>;
export declare const FloorParams: Type.TObject<{
    id: Type.TString;
}>;
export type FloorParams = Static<typeof FloorParams>;
export declare const RoomBody: Type.TObject<{
    name: Type.TString;
    floor: Type.TUnion<[Type.TString, Type.TNull]>;
    icon: Type.TEnum<["home", "bolt", "washer", "box", "dish", "lamp", "monitor", "door", "drop", "moon", "star", "car", "sun", "fan", "flame", "snow", "thermo", "stairs"]>;
}>;
export type RoomBody = Static<typeof RoomBody>;
export declare const CircuitBody: Type.TObject<{
    name: Type.TString;
    parent: Type.TUnion<[Type.TString, Type.TNull]>;
    maxCurrent: Type.TUnion<[Type.TNumber, Type.TNull]>;
    maxPower: Type.TUnion<[Type.TNumber, Type.TNull]>;
    meter: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type CircuitBody = Static<typeof CircuitBody>;
export declare const HouseParams: Type.TObject<{
    id: Type.TString;
}>;
export type HouseParams = Static<typeof HouseParams>;
/** Adresssuche über den Core (Geocoding); die Adresse geht nur im Body, nie in der URL */
export declare const GeocodeBody: Type.TObject<{
    q: Type.TString;
}>;
export type GeocodeBody = Static<typeof GeocodeBody>;
export declare const GeocodeHit: Type.TObject<{
    label: Type.TString;
    lat: Type.TNumber;
    lon: Type.TNumber;
    countryCode: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type GeocodeHit = Static<typeof GeocodeHit>;
export declare const GeocodeResult: Type.TObject<{
    results: Type.TArray<Type.TObject<{
        label: Type.TString;
        lat: Type.TNumber;
        lon: Type.TNumber;
        countryCode: Type.TUnion<[Type.TString, Type.TNull]>;
    }>>;
}>;
export type GeocodeResult = Static<typeof GeocodeResult>;
/** Eingerichtete Dienste für Haus › Standort (aus config.json) */
export declare const LocationServices: Type.TObject<{
    geocode: Type.TBoolean;
    tileUrl: Type.TUnion<[Type.TString, Type.TNull]>;
}>;
export type LocationServices = Static<typeof LocationServices>;

// ── schema/index.d.ts ──
export * from "./api/addons.js";
export * from "./api/auth.js";
export * from "./api/users.js";
export * from "./api/dashboard.js";
export * from "./api/favorites.js";
export * from "./api/devices.js";
export * from "./api/common.js";
export * from "./api/system.js";
export * from "./api/platform.js";
export * from "./api/ws.js";
export * from "./api/views.js";
export * from "./api/marketplace.js";
export * from "./catalog.js";
export * from "./site.js";
export * from "./asset.js";
export * from "./house.js";
export * from "./site-nodes.js";
export * from "./view-icons.js";
export * from "./control.js";
export * from "./control-settings.js";
export * from "./strategy.js";
export * from "./outlook.js";
export * from "./events.js";
export * from "./notifications.js";
export * from "./history.js";
export * from "./system-settings.js";
export * from "./backup.js";
export * from "./discovery.js";
export * from "./manifest.js";
export * from "./settings-schema.js";
export * from "./rpc.js";
export * from "./capabilities.js";
export * from "./core-capabilities.js";

// ── schema/manifest.d.ts ──
import Type, { type Static } from "typebox";
export declare const MANIFEST_FILE = "voltgate-addon.json";
/** 2–40 Zeichen a-z, 0-9 und -, beginnend mit einem Buchstaben */
export declare const ADDON_ID_PATTERN = "^[a-z][a-z0-9-]{1,39}$";
export declare const AddonId: Type.TString;
export declare const AddonCategory: Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>;
export type AddonCategory = Static<typeof AddonCategory>;
/** Berechtigungen, die schon Core 0.8.0 kannte (geschlossen im Katalog-Auszug, → ADR-011) */
export declare const BASE_PERMISSION_FIELDS: {
    network: Type.TOptional<Type.TArray<Type.TString>>;
    history: Type.TOptional<Type.TLiteral<"write">>;
    upload: Type.TOptional<Type.TObject<{
        maxMb: Type.TInteger;
    }>>;
};
/**
 * `network` ist nur eine Angabe zur Transparenz. Durchgesetzt werden `history`, `upload` (beide mit
 * Bestätigung beim Aktivieren) und `location` (ohne Bestätigung: sonst liefert `core.location` keine
 * Breite und Länge).
 */
export declare const AddonPermissions: Type.TObject<{
    location: Type.TOptional<Type.TLiteral<"read">>;
    network: Type.TOptional<Type.TArray<Type.TString>>;
    history: Type.TOptional<Type.TLiteral<"write">>;
    upload: Type.TOptional<Type.TObject<{
        maxMb: Type.TInteger;
    }>>;
}>;
export type AddonPermissions = Static<typeof AddonPermissions>;
export declare const AddonRuntime: Type.TUnion<[Type.TLiteral<"worker">, Type.TLiteral<"process">]>;
export type AddonRuntime = Static<typeof AddonRuntime>;
/** Plattform eines Sidecars im Format `<os>-<arch>` wie `process.platform`/`process.arch` */
export declare const PLATFORM_PATTERN = "^(linux|darwin)-(arm64|x64)$";
export declare const ProcessDef: Type.TObject<{
    bin: Type.TRecord<"^.*$", Type.TString>;
}>;
/** Gerätetyp: Kleinbuchstaben, Ziffern und `-`, z. B. `tapo-plug` */
export declare const DEVICE_TYPE_PATTERN = "^[a-z][a-z0-9-]{0,39}$";
/** Höchstzahl an Gerätetypen eines Addons */
export declare const MAX_DEVICE_TYPES = 50;
/** Höchstzahl an Capabilities, die ein Gerätetyp liefert */
export declare const MAX_DEVICE_PROVIDES = 20;
/** Höchstzahl früherer Typen, die ein Gerätetyp ersetzt */
export declare const MAX_DEVICE_REPLACES = 10;
/** Höchstzahl vorgeschlagener Geräte eines Gerätetyps */
export declare const MAX_DEVICE_ASSETS = 5;
/** Funktion eines Geräts, das an einer Verbindung dieses Typs entsteht (ohne Dienst) */
export declare const SuggestedAssetFunction: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"grid">]>;
export type SuggestedAssetFunction = Static<typeof SuggestedAssetFunction>;
/**
 * Früherer Gerätetyp desselben Addons, den dieser Typ ersetzt: Der Core schreibt Verbindungen des
 * alten Typs beim Installieren, Aktualisieren und Start um (`type` = dieser Typ, `provides` aus dem
 * Eintrag, `config` = gespeichert ergänzt um `config` des Eintrags)
 */
export declare const ReplacedDeviceType: Type.TObject<{
    type: Type.TString;
    provides: Type.TArray<Type.TString>;
    config: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>>;
}>;
export type ReplacedDeviceType = Static<typeof ReplacedDeviceType>;
/**
 * Gerätetyp eines Addons. `provides` nennt, was ein Gerät des Typs höchstens kann: Core-Capabilities,
 * eigene (`<id>.<name>@<n>` unter `capabilities`) oder die einer Abhängigkeit; was eine Verbindung
 * wirklich kann, meldet der Verbindungstest. Datenpunkte gelten nach `staleAfter` Sekunden als
 * veraltet (Standard 3 × `pollInterval`, mindestens 30 s).
 */
export declare const DeviceTypeDef: Type.TObject<{
    type: Type.TString;
    name: Type.TString;
    /** Hinweis im Dialog „Gerät hinzufügen“ (z. B. was im Gerät vorher freizuschalten ist) */
    description: Type.TOptional<Type.TString>;
    /** Im Dialog als „empfohlen“ markiert */
    recommended: Type.TOptional<Type.TBoolean>;
    provides: Type.TArray<Type.TString>;
    config: Type.TOptional<Type.TObject<{
        groups: Type.TOptional<Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
        }>>>;
        fields: Type.TArray<Type.TUnion<[Type.TObject<{
            default: Type.TOptional<Type.TString>;
            minLength: Type.TOptional<Type.TInteger>;
            maxLength: Type.TOptional<Type.TInteger>;
            pattern: Type.TOptional<Type.TString>;
            generate: Type.TOptional<Type.TObject<{
                prefix: Type.TOptional<Type.TString>;
                length: Type.TInteger;
            }>>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"string">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            unit: Type.TOptional<Type.TString>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            step: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"number">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TBoolean>;
            display: Type.TOptional<Type.TLiteral<"chip">>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"boolean">;
        }>, Type.TObject<{
            options: Type.TArray<Type.TObject<{
                value: Type.TString;
                label: Type.TString;
            }>>;
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"select">;
        }>, Type.TObject<{
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"secret">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"host">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"duration">;
        }>, Type.TObject<{
            item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
            default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            maxItems: Type.TOptional<Type.TInteger>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"list">;
        }>, Type.TObject<{
            capability: Type.TString;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"deviceRef">;
        }>, Type.TObject<{
            nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
            multiple: Type.TOptional<Type.TBoolean>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"nodeRef">;
        }>]>>;
    }>>;
    pollInterval: Type.TOptional<Type.TNumber>;
    staleAfter: Type.TOptional<Type.TNumber>;
    replaces: Type.TOptional<Type.TArray<Type.TObject<{
        type: Type.TString;
        provides: Type.TArray<Type.TString>;
        config: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>>;
    }>>>;
    /** Geräte, die das Formular „Einordnen“ für eine Verbindung dieses Typs vorschlägt, in dieser Reihenfolge */
    assets: Type.TOptional<Type.TArray<Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"grid">]>>>;
}>;
export type DeviceTypeDef = Static<typeof DeviceTypeDef>;
/** Zielknoten einer Strategie: Verbraucher bzw. Speicher */
export declare const StrategyTargetType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>;
export type StrategyTargetType = Static<typeof StrategyTargetType>;
/**
 * Strategie eines Addons: liest `uses` (Capabilities), wirkt auf Knoten der Arten `targets` und hat
 * pro Zielknoten eine Config nach `config.<art>` (bearbeitet in `consumer.actions` bzw.
 * `storage.actions`). Secrets gehören in die Settings des Addons, nicht in die Config.
 */
export declare const StrategyDef: Type.TObject<{
    id: Type.TString;
    name: Type.TString;
    description: Type.TOptional<Type.TString>;
    uses: Type.TArray<Type.TString>;
    targets: Type.TArray<Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>>;
    config: Type.TOptional<Type.TObject<{
        consumer: Type.TOptional<Type.TObject<{
            groups: Type.TOptional<Type.TArray<Type.TObject<{
                id: Type.TString;
                label: Type.TString;
            }>>>;
            fields: Type.TArray<Type.TUnion<[Type.TObject<{
                default: Type.TOptional<Type.TString>;
                minLength: Type.TOptional<Type.TInteger>;
                maxLength: Type.TOptional<Type.TInteger>;
                pattern: Type.TOptional<Type.TString>;
                generate: Type.TOptional<Type.TObject<{
                    prefix: Type.TOptional<Type.TString>;
                    length: Type.TInteger;
                }>>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"string">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                unit: Type.TOptional<Type.TString>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                step: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"number">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TBoolean>;
                display: Type.TOptional<Type.TLiteral<"chip">>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"boolean">;
            }>, Type.TObject<{
                options: Type.TArray<Type.TObject<{
                    value: Type.TString;
                    label: Type.TString;
                }>>;
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"select">;
            }>, Type.TObject<{
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"secret">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"host">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"duration">;
            }>, Type.TObject<{
                item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                maxItems: Type.TOptional<Type.TInteger>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"list">;
            }>, Type.TObject<{
                capability: Type.TString;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"deviceRef">;
            }>, Type.TObject<{
                nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                multiple: Type.TOptional<Type.TBoolean>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"nodeRef">;
            }>]>>;
        }>>;
        storage: Type.TOptional<Type.TObject<{
            groups: Type.TOptional<Type.TArray<Type.TObject<{
                id: Type.TString;
                label: Type.TString;
            }>>>;
            fields: Type.TArray<Type.TUnion<[Type.TObject<{
                default: Type.TOptional<Type.TString>;
                minLength: Type.TOptional<Type.TInteger>;
                maxLength: Type.TOptional<Type.TInteger>;
                pattern: Type.TOptional<Type.TString>;
                generate: Type.TOptional<Type.TObject<{
                    prefix: Type.TOptional<Type.TString>;
                    length: Type.TInteger;
                }>>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"string">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                unit: Type.TOptional<Type.TString>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                step: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"number">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TBoolean>;
                display: Type.TOptional<Type.TLiteral<"chip">>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"boolean">;
            }>, Type.TObject<{
                options: Type.TArray<Type.TObject<{
                    value: Type.TString;
                    label: Type.TString;
                }>>;
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"select">;
            }>, Type.TObject<{
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"secret">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"host">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"duration">;
            }>, Type.TObject<{
                item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                maxItems: Type.TOptional<Type.TInteger>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"list">;
            }>, Type.TObject<{
                capability: Type.TString;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"deviceRef">;
            }>, Type.TObject<{
                nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                multiple: Type.TOptional<Type.TBoolean>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"nodeRef">;
            }>]>>;
        }>>;
    }>>;
}>;
export type StrategyDef = Static<typeof StrategyDef>;
export declare const ViewSlot: Type.TUnion<[Type.TLiteral<"page">, Type.TLiteral<"dashboard.card">, Type.TLiteral<"consumer.actions">, Type.TLiteral<"storage.actions">, Type.TLiteral<"device.detail">, Type.TLiteral<"settings.section">]>;
export type ViewSlot = Static<typeof ViewSlot>;
/** Symbole der Navigation für Seiten (`page`): Icons von `voltgate-icon`, dazu der alte Name `tree` */
export declare const ViewIcon: Type.TUnion<[Type.TLiteral<"home">, Type.TLiteral<"bolt">, Type.TLiteral<"sun">, Type.TLiteral<"battery">, Type.TLiteral<"grid">, Type.TLiteral<"plug">, Type.TLiteral<"car">, Type.TLiteral<"chart">, Type.TLiteral<"addons">, Type.TLiteral<"users">, Type.TLiteral<"user">, Type.TLiteral<"sliders">, Type.TLiteral<"pin">, Type.TLiteral<"clock">, Type.TLiteral<"layers">, Type.TLiteral<"door">, Type.TLiteral<"thermo">, Type.TLiteral<"washer">, Type.TLiteral<"dish">, Type.TLiteral<"lamp">, Type.TLiteral<"snow">, Type.TLiteral<"drop">, Type.TLiteral<"flame">, Type.TLiteral<"monitor">, Type.TLiteral<"radiator">, Type.TLiteral<"fan">, Type.TLiteral<"gauge">, Type.TLiteral<"tag">, Type.TLiteral<"cloud">, Type.TLiteral<"cloudsun">, Type.TLiteral<"shield">, Type.TLiteral<"check">, Type.TLiteral<"plus">, Type.TLiteral<"minus">, Type.TLiteral<"search">, Type.TLiteral<"chev-r">, Type.TLiteral<"chev-l">, Type.TLiteral<"chev-d">, Type.TLiteral<"chev-u">, Type.TLiteral<"arrow-r">, Type.TLiteral<"arrow-u">, Type.TLiteral<"arrow-d">, Type.TLiteral<"lock">, Type.TLiteral<"unlock">, Type.TLiteral<"eye">, Type.TLiteral<"key">, Type.TLiteral<"download">, Type.TLiteral<"upload">, Type.TLiteral<"refresh">, Type.TLiteral<"power">, Type.TLiteral<"star">, Type.TLiteral<"store">, Type.TLiteral<"wifi">, Type.TLiteral<"more">, Type.TLiteral<"x">, Type.TLiteral<"info">, Type.TLiteral<"alert">, Type.TLiteral<"grip">, Type.TLiteral<"logout">, Type.TLiteral<"globe">, Type.TLiteral<"calendar">, Type.TLiteral<"list">, Type.TLiteral<"tiles">, Type.TLiteral<"fuse">, Type.TLiteral<"sparkle">, Type.TLiteral<"code">, Type.TLiteral<"moon">, Type.TLiteral<"tablet">, Type.TLiteral<"phone">, Type.TLiteral<"edit">, Type.TLiteral<"trash">, Type.TLiteral<"filter">, Type.TLiteral<"link">, Type.TLiteral<"bell">, Type.TLiteral<"leaf">, Type.TLiteral<"pause">, Type.TLiteral<"sort">, Type.TLiteral<"menu">, Type.TLiteral<"panel-l">, Type.TLiteral<"panel-r">, Type.TLiteral<"box">, Type.TLiteral<"map">, Type.TLiteral<"stairs">, Type.TLiteral<"tree">]>;
export type ViewIcon = Static<typeof ViewIcon>;
/**
 * Web Component für einen Slot. Seiten (`page`) brauchen `label` und erscheinen in der Navigation
 * unter `#/a/<addon-id>/<path>`; `order` sortiert Seiten und Karten. Fehlt eine Capability aus
 * `requires` in der Anlage, blendet die Shell die View aus.
 */
export declare const ViewDef: Type.TObject<{
    slot: Type.TUnion<[Type.TLiteral<"page">, Type.TLiteral<"dashboard.card">, Type.TLiteral<"consumer.actions">, Type.TLiteral<"storage.actions">, Type.TLiteral<"device.detail">, Type.TLiteral<"settings.section">]>;
    module: Type.TString;
    element: Type.TString;
    label: Type.TOptional<Type.TString>;
    icon: Type.TOptional<Type.TUnion<[Type.TLiteral<"home">, Type.TLiteral<"bolt">, Type.TLiteral<"sun">, Type.TLiteral<"battery">, Type.TLiteral<"grid">, Type.TLiteral<"plug">, Type.TLiteral<"car">, Type.TLiteral<"chart">, Type.TLiteral<"addons">, Type.TLiteral<"users">, Type.TLiteral<"user">, Type.TLiteral<"sliders">, Type.TLiteral<"pin">, Type.TLiteral<"clock">, Type.TLiteral<"layers">, Type.TLiteral<"door">, Type.TLiteral<"thermo">, Type.TLiteral<"washer">, Type.TLiteral<"dish">, Type.TLiteral<"lamp">, Type.TLiteral<"snow">, Type.TLiteral<"drop">, Type.TLiteral<"flame">, Type.TLiteral<"monitor">, Type.TLiteral<"radiator">, Type.TLiteral<"fan">, Type.TLiteral<"gauge">, Type.TLiteral<"tag">, Type.TLiteral<"cloud">, Type.TLiteral<"cloudsun">, Type.TLiteral<"shield">, Type.TLiteral<"check">, Type.TLiteral<"plus">, Type.TLiteral<"minus">, Type.TLiteral<"search">, Type.TLiteral<"chev-r">, Type.TLiteral<"chev-l">, Type.TLiteral<"chev-d">, Type.TLiteral<"chev-u">, Type.TLiteral<"arrow-r">, Type.TLiteral<"arrow-u">, Type.TLiteral<"arrow-d">, Type.TLiteral<"lock">, Type.TLiteral<"unlock">, Type.TLiteral<"eye">, Type.TLiteral<"key">, Type.TLiteral<"download">, Type.TLiteral<"upload">, Type.TLiteral<"refresh">, Type.TLiteral<"power">, Type.TLiteral<"star">, Type.TLiteral<"store">, Type.TLiteral<"wifi">, Type.TLiteral<"more">, Type.TLiteral<"x">, Type.TLiteral<"info">, Type.TLiteral<"alert">, Type.TLiteral<"grip">, Type.TLiteral<"logout">, Type.TLiteral<"globe">, Type.TLiteral<"calendar">, Type.TLiteral<"list">, Type.TLiteral<"tiles">, Type.TLiteral<"fuse">, Type.TLiteral<"sparkle">, Type.TLiteral<"code">, Type.TLiteral<"moon">, Type.TLiteral<"tablet">, Type.TLiteral<"phone">, Type.TLiteral<"edit">, Type.TLiteral<"trash">, Type.TLiteral<"filter">, Type.TLiteral<"link">, Type.TLiteral<"bell">, Type.TLiteral<"leaf">, Type.TLiteral<"pause">, Type.TLiteral<"sort">, Type.TLiteral<"menu">, Type.TLiteral<"panel-l">, Type.TLiteral<"panel-r">, Type.TLiteral<"box">, Type.TLiteral<"map">, Type.TLiteral<"stairs">, Type.TLiteral<"tree">]>>;
    path: Type.TOptional<Type.TString>;
    requires: Type.TOptional<Type.TArray<Type.TString>>;
    order: Type.TOptional<Type.TInteger>;
}>;
export type ViewDef = Static<typeof ViewDef>;
/**
 * mDNS-Service-Typ im Manifest, z. B. `_shelly._tcp` oder `_go-e_go-eCharger._tcp` (Unterstrich und
 * Großbuchstaben, nicht nach RFC 6763, aber im Feld üblich). Der Core vergleicht ohne Rücksicht auf
 * Groß- und Kleinschreibung. Obermenge von `LEGACY_MDNS_TYPE_PATTERN`.
 */
export declare const MDNS_TYPE_PATTERN = "^_[A-Za-z0-9_-]{1,40}\\._(tcp|udp)$";
/**
 * Muster der Cores bis 0.10. Gilt weiter für `discovery.mdns` im Katalog-Index, weil ältere Cores
 * sonst den ganzen Index verwerfen; andere Typen stehen dort unter `discovery.extraMdns` (→ ADR-011)
 */
export declare const LEGACY_MDNS_TYPE_PATTERN = "^_[a-z0-9-]{1,40}\\._(tcp|udp)$";
/** Höchstzahl an mDNS-Service-Typen eines Addons */
export declare const MAX_MDNS_TYPES = 20;
export declare const AddonManifest: Type.TObject<{
    id: Type.TString;
    version: Type.TString;
    license: Type.TString;
    name: Type.TString;
    description: Type.TString;
    engines: Type.TObject<{
        voltgate: Type.TString;
    }>;
    categories: Type.TArray<Type.TUnion<[Type.TLiteral<"device">, Type.TLiteral<"function">, Type.TLiteral<"view">, Type.TLiteral<"locale">]>>;
    dependencies: Type.TOptional<Type.TRecord<"^.*$", Type.TString>>;
    permissions: Type.TOptional<Type.TObject<{
        location: Type.TOptional<Type.TLiteral<"read">>;
        network: Type.TOptional<Type.TArray<Type.TString>>;
        history: Type.TOptional<Type.TLiteral<"write">>;
        upload: Type.TOptional<Type.TObject<{
            maxMb: Type.TInteger;
        }>>;
    }>>;
    runtime: Type.TOptional<Type.TUnion<[Type.TLiteral<"worker">, Type.TLiteral<"process">]>>;
    worker: Type.TOptional<Type.TString>;
    process: Type.TOptional<Type.TObject<{
        bin: Type.TRecord<"^.*$", Type.TString>;
    }>>;
    devices: Type.TOptional<Type.TArray<Type.TObject<{
        type: Type.TString;
        name: Type.TString;
        /** Hinweis im Dialog „Gerät hinzufügen“ (z. B. was im Gerät vorher freizuschalten ist) */
        description: Type.TOptional<Type.TString>;
        /** Im Dialog als „empfohlen“ markiert */
        recommended: Type.TOptional<Type.TBoolean>;
        provides: Type.TArray<Type.TString>;
        config: Type.TOptional<Type.TObject<{
            groups: Type.TOptional<Type.TArray<Type.TObject<{
                id: Type.TString;
                label: Type.TString;
            }>>>;
            fields: Type.TArray<Type.TUnion<[Type.TObject<{
                default: Type.TOptional<Type.TString>;
                minLength: Type.TOptional<Type.TInteger>;
                maxLength: Type.TOptional<Type.TInteger>;
                pattern: Type.TOptional<Type.TString>;
                generate: Type.TOptional<Type.TObject<{
                    prefix: Type.TOptional<Type.TString>;
                    length: Type.TInteger;
                }>>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"string">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                unit: Type.TOptional<Type.TString>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                step: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"number">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TBoolean>;
                display: Type.TOptional<Type.TLiteral<"chip">>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"boolean">;
            }>, Type.TObject<{
                options: Type.TArray<Type.TObject<{
                    value: Type.TString;
                    label: Type.TString;
                }>>;
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"select">;
            }>, Type.TObject<{
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"secret">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"host">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"duration">;
            }>, Type.TObject<{
                item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                maxItems: Type.TOptional<Type.TInteger>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"list">;
            }>, Type.TObject<{
                capability: Type.TString;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"deviceRef">;
            }>, Type.TObject<{
                nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                multiple: Type.TOptional<Type.TBoolean>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"nodeRef">;
            }>]>>;
        }>>;
        pollInterval: Type.TOptional<Type.TNumber>;
        staleAfter: Type.TOptional<Type.TNumber>;
        replaces: Type.TOptional<Type.TArray<Type.TObject<{
            type: Type.TString;
            provides: Type.TArray<Type.TString>;
            config: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>>;
        }>>>;
        /** Geräte, die das Formular „Einordnen“ für eine Verbindung dieses Typs vorschlägt, in dieser Reihenfolge */
        assets: Type.TOptional<Type.TArray<Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"grid">]>>>;
    }>>>;
    capabilities: Type.TOptional<Type.TArray<Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        datapoints: Type.TArray<Type.TObject<{
            key: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
            label: Type.TString;
            unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
            optional: Type.TOptional<Type.TBoolean>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            values: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            item: Type.TOptional<Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">]>>;
            slotKey: Type.TOptional<Type.TString>;
        }>>;
        commands: Type.TOptional<Type.TArray<Type.TObject<{
            name: Type.TString;
            label: Type.TString;
            args: Type.TArray<Type.TObject<{
                key: Type.TString;
                type: Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">, Type.TLiteral<"boolean">, Type.TLiteral<"string">, Type.TLiteral<"enum">, Type.TLiteral<"list">, Type.TLiteral<"slots">]>;
                label: Type.TString;
                unit: Type.TOptional<Type.TUnion<[Type.TLiteral<"W">, Type.TLiteral<"Wh">, Type.TLiteral<"A">, Type.TLiteral<"V">, Type.TLiteral<"%">, Type.TLiteral<"ct/kWh">, Type.TLiteral<"s">, Type.TLiteral<"Hz">, Type.TLiteral<"°C">]>>;
                optional: Type.TOptional<Type.TBoolean>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                values: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                item: Type.TOptional<Type.TUnion<[Type.TLiteral<"number">, Type.TLiteral<"integer">]>>;
                slotKey: Type.TOptional<Type.TString>;
            }>>;
            confirms: Type.TOptional<Type.TRecord<"^.*$", Type.TString>>;
        }>>>;
    }>>>;
    strategies: Type.TOptional<Type.TArray<Type.TObject<{
        id: Type.TString;
        name: Type.TString;
        description: Type.TOptional<Type.TString>;
        uses: Type.TArray<Type.TString>;
        targets: Type.TArray<Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>>;
        config: Type.TOptional<Type.TObject<{
            consumer: Type.TOptional<Type.TObject<{
                groups: Type.TOptional<Type.TArray<Type.TObject<{
                    id: Type.TString;
                    label: Type.TString;
                }>>>;
                fields: Type.TArray<Type.TUnion<[Type.TObject<{
                    default: Type.TOptional<Type.TString>;
                    minLength: Type.TOptional<Type.TInteger>;
                    maxLength: Type.TOptional<Type.TInteger>;
                    pattern: Type.TOptional<Type.TString>;
                    generate: Type.TOptional<Type.TObject<{
                        prefix: Type.TOptional<Type.TString>;
                        length: Type.TInteger;
                    }>>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"string">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TNumber>;
                    unit: Type.TOptional<Type.TString>;
                    min: Type.TOptional<Type.TNumber>;
                    max: Type.TOptional<Type.TNumber>;
                    step: Type.TOptional<Type.TNumber>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"number">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TBoolean>;
                    display: Type.TOptional<Type.TLiteral<"chip">>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"boolean">;
                }>, Type.TObject<{
                    options: Type.TArray<Type.TObject<{
                        value: Type.TString;
                        label: Type.TString;
                    }>>;
                    default: Type.TOptional<Type.TString>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"select">;
                }>, Type.TObject<{
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"secret">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TString>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"host">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TNumber>;
                    min: Type.TOptional<Type.TNumber>;
                    max: Type.TOptional<Type.TNumber>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"duration">;
                }>, Type.TObject<{
                    item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                    default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                    maxItems: Type.TOptional<Type.TInteger>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"list">;
                }>, Type.TObject<{
                    capability: Type.TString;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"deviceRef">;
                }>, Type.TObject<{
                    nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                    multiple: Type.TOptional<Type.TBoolean>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"nodeRef">;
                }>]>>;
            }>>;
            storage: Type.TOptional<Type.TObject<{
                groups: Type.TOptional<Type.TArray<Type.TObject<{
                    id: Type.TString;
                    label: Type.TString;
                }>>>;
                fields: Type.TArray<Type.TUnion<[Type.TObject<{
                    default: Type.TOptional<Type.TString>;
                    minLength: Type.TOptional<Type.TInteger>;
                    maxLength: Type.TOptional<Type.TInteger>;
                    pattern: Type.TOptional<Type.TString>;
                    generate: Type.TOptional<Type.TObject<{
                        prefix: Type.TOptional<Type.TString>;
                        length: Type.TInteger;
                    }>>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"string">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TNumber>;
                    unit: Type.TOptional<Type.TString>;
                    min: Type.TOptional<Type.TNumber>;
                    max: Type.TOptional<Type.TNumber>;
                    step: Type.TOptional<Type.TNumber>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"number">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TBoolean>;
                    display: Type.TOptional<Type.TLiteral<"chip">>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"boolean">;
                }>, Type.TObject<{
                    options: Type.TArray<Type.TObject<{
                        value: Type.TString;
                        label: Type.TString;
                    }>>;
                    default: Type.TOptional<Type.TString>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"select">;
                }>, Type.TObject<{
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"secret">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TString>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"host">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TNumber>;
                    min: Type.TOptional<Type.TNumber>;
                    max: Type.TOptional<Type.TNumber>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"duration">;
                }>, Type.TObject<{
                    item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                    default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                    maxItems: Type.TOptional<Type.TInteger>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"list">;
                }>, Type.TObject<{
                    capability: Type.TString;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"deviceRef">;
                }>, Type.TObject<{
                    nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                    multiple: Type.TOptional<Type.TBoolean>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"nodeRef">;
                }>]>>;
            }>>;
        }>>;
    }>>>;
    views: Type.TOptional<Type.TArray<Type.TObject<{
        slot: Type.TUnion<[Type.TLiteral<"page">, Type.TLiteral<"dashboard.card">, Type.TLiteral<"consumer.actions">, Type.TLiteral<"storage.actions">, Type.TLiteral<"device.detail">, Type.TLiteral<"settings.section">]>;
        module: Type.TString;
        element: Type.TString;
        label: Type.TOptional<Type.TString>;
        icon: Type.TOptional<Type.TUnion<[Type.TLiteral<"home">, Type.TLiteral<"bolt">, Type.TLiteral<"sun">, Type.TLiteral<"battery">, Type.TLiteral<"grid">, Type.TLiteral<"plug">, Type.TLiteral<"car">, Type.TLiteral<"chart">, Type.TLiteral<"addons">, Type.TLiteral<"users">, Type.TLiteral<"user">, Type.TLiteral<"sliders">, Type.TLiteral<"pin">, Type.TLiteral<"clock">, Type.TLiteral<"layers">, Type.TLiteral<"door">, Type.TLiteral<"thermo">, Type.TLiteral<"washer">, Type.TLiteral<"dish">, Type.TLiteral<"lamp">, Type.TLiteral<"snow">, Type.TLiteral<"drop">, Type.TLiteral<"flame">, Type.TLiteral<"monitor">, Type.TLiteral<"radiator">, Type.TLiteral<"fan">, Type.TLiteral<"gauge">, Type.TLiteral<"tag">, Type.TLiteral<"cloud">, Type.TLiteral<"cloudsun">, Type.TLiteral<"shield">, Type.TLiteral<"check">, Type.TLiteral<"plus">, Type.TLiteral<"minus">, Type.TLiteral<"search">, Type.TLiteral<"chev-r">, Type.TLiteral<"chev-l">, Type.TLiteral<"chev-d">, Type.TLiteral<"chev-u">, Type.TLiteral<"arrow-r">, Type.TLiteral<"arrow-u">, Type.TLiteral<"arrow-d">, Type.TLiteral<"lock">, Type.TLiteral<"unlock">, Type.TLiteral<"eye">, Type.TLiteral<"key">, Type.TLiteral<"download">, Type.TLiteral<"upload">, Type.TLiteral<"refresh">, Type.TLiteral<"power">, Type.TLiteral<"star">, Type.TLiteral<"store">, Type.TLiteral<"wifi">, Type.TLiteral<"more">, Type.TLiteral<"x">, Type.TLiteral<"info">, Type.TLiteral<"alert">, Type.TLiteral<"grip">, Type.TLiteral<"logout">, Type.TLiteral<"globe">, Type.TLiteral<"calendar">, Type.TLiteral<"list">, Type.TLiteral<"tiles">, Type.TLiteral<"fuse">, Type.TLiteral<"sparkle">, Type.TLiteral<"code">, Type.TLiteral<"moon">, Type.TLiteral<"tablet">, Type.TLiteral<"phone">, Type.TLiteral<"edit">, Type.TLiteral<"trash">, Type.TLiteral<"filter">, Type.TLiteral<"link">, Type.TLiteral<"bell">, Type.TLiteral<"leaf">, Type.TLiteral<"pause">, Type.TLiteral<"sort">, Type.TLiteral<"menu">, Type.TLiteral<"panel-l">, Type.TLiteral<"panel-r">, Type.TLiteral<"box">, Type.TLiteral<"map">, Type.TLiteral<"stairs">, Type.TLiteral<"tree">]>>;
        path: Type.TOptional<Type.TString>;
        requires: Type.TOptional<Type.TArray<Type.TString>>;
        order: Type.TOptional<Type.TInteger>;
    }>>>;
    discovery: Type.TOptional<Type.TObject<{
        /** Service-Typen wie `_shelly._tcp`; Treffer gehen an `discover.identify` */
        mdns: Type.TOptional<Type.TArray<Type.TString>>;
        /** Das Addon sucht selbst (`discover.scan`) */
        scan: Type.TOptional<Type.TBoolean>;
    }>>;
    settings: Type.TOptional<Type.TObject<{
        groups: Type.TOptional<Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
        }>>>;
        fields: Type.TArray<Type.TUnion<[Type.TObject<{
            default: Type.TOptional<Type.TString>;
            minLength: Type.TOptional<Type.TInteger>;
            maxLength: Type.TOptional<Type.TInteger>;
            pattern: Type.TOptional<Type.TString>;
            generate: Type.TOptional<Type.TObject<{
                prefix: Type.TOptional<Type.TString>;
                length: Type.TInteger;
            }>>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"string">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            unit: Type.TOptional<Type.TString>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            step: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"number">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TBoolean>;
            display: Type.TOptional<Type.TLiteral<"chip">>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"boolean">;
        }>, Type.TObject<{
            options: Type.TArray<Type.TObject<{
                value: Type.TString;
                label: Type.TString;
            }>>;
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"select">;
        }>, Type.TObject<{
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"secret">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"host">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"duration">;
        }>, Type.TObject<{
            item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
            default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            maxItems: Type.TOptional<Type.TInteger>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"list">;
        }>, Type.TObject<{
            capability: Type.TString;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"deviceRef">;
        }>, Type.TObject<{
            nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
            multiple: Type.TOptional<Type.TBoolean>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"nodeRef">;
        }>]>>;
    }>>;
    locales: Type.TOptional<Type.TArray<Type.TString>>;
}>;
export type AddonManifest = Static<typeof AddonManifest>;

// ── schema/notifications.d.ts ──
import Type, { type Static } from "typebox";
/** Meldungen, die sich je Gerät einstellen lassen, in der Reihenfolge der Anzeige */
export declare const NOTIFICATION_KINDS: readonly ["started", "finished", "unreachable", "planMissed"];
export declare const NotificationKind: Type.TUnion<[Type.TLiteral<"started">, Type.TLiteral<"finished">, Type.TLiteral<"unreachable">, Type.TLiteral<"planMissed">]>;
export type NotificationKind = Static<typeof NotificationKind>;
/** `once`: die nächste Meldung, danach steht die Regel auf `off` */
export declare const NotificationMode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>;
export type NotificationMode = Static<typeof NotificationMode>;
/** Wann ein Verbraucher als fertig gilt */
export declare const RunSettings: Type.TObject<{
    threshold: Type.TNumber;
    delay: Type.TInteger;
}>;
export type RunSettings = Static<typeof RunSettings>;
export declare const NotificationRule: Type.TObject<{
    kind: Type.TUnion<[Type.TLiteral<"started">, Type.TLiteral<"finished">, Type.TLiteral<"unreachable">, Type.TLiteral<"planMissed">]>;
    mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>;
}>;
export type NotificationRule = Static<typeof NotificationRule>;
export declare const NotificationDelivery: Type.TUnion<[Type.TLiteral<"ready">, Type.TLiteral<"no-channel">, Type.TLiteral<"missing">]>;
export type NotificationDelivery = Static<typeof NotificationDelivery>;
export declare const AssetNotifications: Type.TObject<{
    asset: Type.TString;
    rules: Type.TArray<Type.TObject<{
        kind: Type.TUnion<[Type.TLiteral<"started">, Type.TLiteral<"finished">, Type.TLiteral<"unreachable">, Type.TLiteral<"planMissed">]>;
        mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>;
    }>>;
    run: Type.TUnion<[Type.TObject<{
        threshold: Type.TNumber;
        delay: Type.TInteger;
        source: Type.TUnion<[Type.TLiteral<"power">, Type.TLiteral<"charger">]>;
    }>, Type.TNull]>;
    running: Type.TBoolean;
    delivery: Type.TUnion<[Type.TLiteral<"ready">, Type.TLiteral<"no-channel">, Type.TLiteral<"missing">]>;
}>;
export type AssetNotifications = Static<typeof AssetNotifications>;
export declare const NotificationRuleParams: Type.TObject<{
    id: Type.TString;
    kind: Type.TUnion<[Type.TLiteral<"started">, Type.TLiteral<"finished">, Type.TLiteral<"unreachable">, Type.TLiteral<"planMissed">]>;
}>;
export declare const NotificationModeBody: Type.TObject<{
    mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>;
}>;
/** Gespeicherte Regeln; fehlende Meldungen haben die Vorgabe */
export declare const NotificationRules: Type.TObject<{
    started: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
    finished: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
    unreachable: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
    planMissed: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
}>;
export type NotificationRules = Static<typeof NotificationRules>;
/** Eintrag der Tabelle `asset_notifications`; `null` = Vorgabe */
export declare const StoredNotifications: Type.TObject<{
    asset: Type.TString;
    rules: Type.TObject<{
        started: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
        finished: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
        unreachable: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
        planMissed: Type.TOptional<Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"once">, Type.TLiteral<"always">]>>;
    }>;
    threshold: Type.TUnion<[Type.TNumber, Type.TNull]>;
    delay: Type.TUnion<[Type.TInteger, Type.TNull]>;
}>;
export type StoredNotifications = Static<typeof StoredNotifications>;

// ── schema/outlook.d.ts ──
import Type, { type Static } from "typebox";
/** Geplante Zeit einer Strategie im Format der Vorgaben (`kind` wie `Directive`) */
export declare const OutlookSlot: Type.TObject<{
    start: Type.TNumber;
    end: Type.TNumber;
    kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
    value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
}>;
export type OutlookSlot = Static<typeof OutlookSlot>;
/** Punkt des geplanten Ladestands; dazwischen verläuft er gerade */
export declare const OutlookSocPoint: Type.TObject<{
    ts: Type.TNumber;
    value: Type.TNumber;
}>;
export type OutlookSocPoint = Static<typeof OutlookSocPoint>;
/**
 * Geplanter Ladestand eines Speichers mit den Kennzahlen des Plans. Energien, Ladeziel und Haltedauer
 * gelten für die nächsten 24 h, bei kürzerem Plan bis zu dessen Ende
 */
export declare const OutlookStorage: Type.TObject<{
    soc: Type.TArray<Type.TObject<{
        ts: Type.TNumber;
        value: Type.TNumber;
    }>>;
    reserveSoc: Type.TNumber;
    chargePowerW: Type.TNumber;
    gridWh: Type.TNumber;
    demandWh: Type.TNumber;
    pvWh: Type.TNumber;
    targetSoc: Type.TUnion<[Type.TNumber, Type.TNull]>;
    holdMs: Type.TNumber;
    nextChargeAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
}>;
export type OutlookStorage = Static<typeof OutlookStorage>;
/** Beitrag einer Strategie zum Ausblick eines Knotens */
export declare const StrategyOutlook: Type.TObject<{
    slots: Type.TArray<Type.TObject<{
        start: Type.TNumber;
        end: Type.TNumber;
        kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
        value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
    }>>;
    note: Type.TUnion<[Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>, Type.TNull]>;
    deadline: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
    storage: Type.TOptional<Type.TUnion<[Type.TObject<{
        soc: Type.TArray<Type.TObject<{
            ts: Type.TNumber;
            value: Type.TNumber;
        }>>;
        reserveSoc: Type.TNumber;
        chargePowerW: Type.TNumber;
        gridWh: Type.TNumber;
        demandWh: Type.TNumber;
        pvWh: Type.TNumber;
        targetSoc: Type.TUnion<[Type.TNumber, Type.TNull]>;
        holdMs: Type.TNumber;
        nextChargeAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>, Type.TNull]>>;
}>;
export type StrategyOutlook = Static<typeof StrategyOutlook>;
/**
 * Anfrage `strategy.outlook`: ein aktives Ziel der Strategie mit dem Abbild des letzten Zyklus. Für
 * die Vorschau des Gerätedetails kann `target.config` ein noch nicht gespeicherter Entwurf sein und
 * das Abbild das Gerät so zeigen, wie es mit „Schalten erlauben“ stünde.
 */
export declare const StrategyOutlookRequest: Type.TObject<{
    strategy: Type.TString;
    target: Type.TObject<{
        node: Type.TString;
        type: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>;
        config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
    }>;
    image: Type.TObject<{
        ts: Type.TNumber;
        timezone: Type.TString;
        dryRun: Type.TBoolean;
        nodes: Type.TArray<Type.TObject<{
            id: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
            name: Type.TString;
            parent: Type.TUnion<[Type.TString, Type.TNull]>;
            capability: Type.TUnion<[Type.TString, Type.TNull]>;
            readings: Type.TRecord<"^.*$", Type.TObject<{
                value: Type.TUnknown;
                quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
                ts: Type.TNumber;
            }>>;
            settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
        }>>;
        consumers: Type.TArray<Type.TObject<{
            id: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
            priority: Type.TInteger;
            mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
            on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
            power: Type.TUnion<[Type.TNumber, Type.TNull]>;
            reachable: Type.TBoolean;
            charger: Type.TOptional<Type.TUnion<[Type.TObject<{
                phases: Type.TInteger;
                minPower: Type.TNumber;
                maxPower: Type.TNumber;
            }>, Type.TNull]>>;
        }>>;
        tariff: Type.TUnion<[Type.TObject<{
            slots: Type.TArray<Type.TObject<{
                start: Type.TNumber;
                end: Type.TNumber;
                value: Type.TNumber;
            }>>;
            currency: Type.TUnion<[Type.TString, Type.TNull]>;
        }>, Type.TNull]>;
        forecast: Type.TUnion<[Type.TObject<{
            slots: Type.TArray<Type.TObject<{
                start: Type.TNumber;
                end: Type.TNumber;
                value: Type.TNumber;
            }>>;
            remainingToday: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>, Type.TNull]>;
    }>;
    now: Type.TNumber;
}>;
export type StrategyOutlookRequest = Static<typeof StrategyOutlookRequest>;
/** Zustand einer Strategie im Ausblick */
export declare const OutlookState: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"none">, Type.TLiteral<"failed">]>;
export type OutlookState = Static<typeof OutlookState>;
/** Strategie mit aktivem Ziel auf dem Knoten, in der Reihenfolge `control.strategyOrder` */
export declare const OutlookStrategy: Type.TObject<{
    key: Type.TString;
    addon: Type.TString;
    id: Type.TString;
    name: Type.TString;
    state: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"none">, Type.TLiteral<"failed">]>;
    slots: Type.TArray<Type.TObject<{
        start: Type.TNumber;
        end: Type.TNumber;
        kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
        value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
    }>>;
    note: Type.TUnion<[Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>, Type.TNull]>;
    deadline: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
    storage: Type.TOptional<Type.TUnion<[Type.TObject<{
        soc: Type.TArray<Type.TObject<{
            ts: Type.TNumber;
            value: Type.TNumber;
        }>>;
        reserveSoc: Type.TNumber;
        chargePowerW: Type.TNumber;
        gridWh: Type.TNumber;
        demandWh: Type.TNumber;
        pvWh: Type.TNumber;
        targetSoc: Type.TUnion<[Type.TNumber, Type.TNull]>;
        holdMs: Type.TNumber;
        nextChargeAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>, Type.TNull]>>;
}>;
export type OutlookStrategy = Static<typeof OutlookStrategy>;
/** Darf voltgate das Gerät schalten? */
export declare const OutlookSwitching: Type.TUnion<[Type.TLiteral<"allowed">, Type.TLiteral<"not-allowed">, Type.TLiteral<"unsupported">]>;
export type OutlookSwitching = Static<typeof OutlookSwitching>;
/** Zeitreihe im Ausblick (Preise in ct/kWh bzw. PV-Leistung in W), auf 24 h geschnitten */
export declare const OutlookSeries: Type.TObject<{
    slots: Type.TArray<Type.TObject<{
        start: Type.TNumber;
        end: Type.TNumber;
        value: Type.TNumber;
    }>>;
    currency: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
}>;
export type OutlookSeries = Static<typeof OutlookSeries>;
/** Entwürfe der Ziele je Strategie (`<addon>/<id>`); ohne Eintrag gilt das gespeicherte Ziel */
export declare const OutlookPreviewBody: Type.TObject<{
    targets: Type.TRecord<"^.*$", Type.TObject<{
        enabled: Type.TBoolean;
        config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
    }>>;
}>;
export type OutlookPreviewBody = Static<typeof OutlookPreviewBody>;
export declare const AssetOutlook: Type.TObject<{
    asset: Type.TString;
    function: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>;
    from: Type.TNumber;
    to: Type.TNumber;
    switching: Type.TUnion<[Type.TLiteral<"allowed">, Type.TLiteral<"not-allowed">, Type.TLiteral<"unsupported">]>;
    mode: Type.TUnion<[Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>, Type.TNull]>;
    manual: Type.TUnion<[Type.TObject<{
        mode: Type.TUnion<[Type.TLiteral<"on">, Type.TLiteral<"off">]>;
        since: Type.TNumber;
        until: Type.TUnion<[Type.TNumber, Type.TNull]>;
        current: Type.TOptional<Type.TNumber>;
    }>, Type.TNull]>;
    reason: Type.TUnion<[Type.TObject<{
        key: Type.TString;
        params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
    }>, Type.TNull]>;
    threshold: Type.TUnion<[Type.TObject<{
        watts: Type.TUnion<[Type.TNumber, Type.TNull]>;
        need: Type.TUnion<[Type.TNumber, Type.TNull]>;
        sunShare: Type.TNumber;
        basis: Type.TUnion<[Type.TLiteral<"charger">, Type.TLiteral<"nominal">, Type.TLiteral<"learned">, Type.TNull]>;
    }>, Type.TNull]>;
    battery: Type.TUnion<[Type.TObject<{
        mode: Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>, Type.TNull]>;
    strategies: Type.TArray<Type.TObject<{
        key: Type.TString;
        addon: Type.TString;
        id: Type.TString;
        name: Type.TString;
        state: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"none">, Type.TLiteral<"failed">]>;
        slots: Type.TArray<Type.TObject<{
            start: Type.TNumber;
            end: Type.TNumber;
            kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
            value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
        }>>;
        note: Type.TUnion<[Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>, Type.TNull]>;
        deadline: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
        storage: Type.TOptional<Type.TUnion<[Type.TObject<{
            soc: Type.TArray<Type.TObject<{
                ts: Type.TNumber;
                value: Type.TNumber;
            }>>;
            reserveSoc: Type.TNumber;
            chargePowerW: Type.TNumber;
            gridWh: Type.TNumber;
            demandWh: Type.TNumber;
            pvWh: Type.TNumber;
            targetSoc: Type.TUnion<[Type.TNumber, Type.TNull]>;
            holdMs: Type.TNumber;
            nextChargeAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>, Type.TNull]>>;
    }>>;
    prices: Type.TOptional<Type.TUnion<[Type.TObject<{
        slots: Type.TArray<Type.TObject<{
            start: Type.TNumber;
            end: Type.TNumber;
            value: Type.TNumber;
        }>>;
        currency: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    }>, Type.TNull]>>;
    pv: Type.TOptional<Type.TUnion<[Type.TObject<{
        slots: Type.TArray<Type.TObject<{
            start: Type.TNumber;
            end: Type.TNumber;
            value: Type.TNumber;
        }>>;
        currency: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    }>, Type.TNull]>>;
    power: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
}>;
export type AssetOutlook = Static<typeof AssetOutlook>;

// ── schema/rpc.d.ts ──
import Type, { type Static, type TSchema } from "typebox";
/** Größte Nachricht in beide Richtungen (JSON-Text) */
export declare const RPC_MAX_MESSAGE_BYTES: number;
export declare const RpcRequest: Type.TObject<{
    type: Type.TLiteral<"request">;
    id: Type.TInteger;
    method: Type.TString;
    params: Type.TOptional<Type.TUnknown>;
}>;
export declare const RpcErrorBody: Type.TObject<{
    code: Type.TString;
    message: Type.TString;
    details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
}>;
export type RpcErrorBody = Static<typeof RpcErrorBody>;
export declare const RpcResponse: Type.TObject<{
    type: Type.TLiteral<"response">;
    id: Type.TInteger;
    result: Type.TOptional<Type.TUnknown>;
    error: Type.TOptional<Type.TObject<{
        code: Type.TString;
        message: Type.TString;
        details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    }>>;
}>;
export declare const RpcEvent: Type.TObject<{
    type: Type.TLiteral<"event">;
    event: Type.TString;
    payload: Type.TOptional<Type.TUnknown>;
}>;
/** Heartbeat des Watchdogs: der Core sendet `ping`, das Addon antwortet mit `pong` */
export declare const RpcPing: Type.TObject<{
    type: Type.TLiteral<"ping">;
    seq: Type.TInteger;
}>;
export declare const RpcPong: Type.TObject<{
    type: Type.TLiteral<"pong">;
    seq: Type.TInteger;
}>;
export declare const RpcMessage: Type.TUnion<[Type.TObject<{
    type: Type.TLiteral<"request">;
    id: Type.TInteger;
    method: Type.TString;
    params: Type.TOptional<Type.TUnknown>;
}>, Type.TObject<{
    type: Type.TLiteral<"response">;
    id: Type.TInteger;
    result: Type.TOptional<Type.TUnknown>;
    error: Type.TOptional<Type.TObject<{
        code: Type.TString;
        message: Type.TString;
        details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    }>>;
}>, Type.TObject<{
    type: Type.TLiteral<"event">;
    event: Type.TString;
    payload: Type.TOptional<Type.TUnknown>;
}>, Type.TObject<{
    type: Type.TLiteral<"ping">;
    seq: Type.TInteger;
}>, Type.TObject<{
    type: Type.TLiteral<"pong">;
    seq: Type.TInteger;
}>]>;
export type RpcMessage = Static<typeof RpcMessage>;
export declare const RouteMethod: Type.TUnion<[Type.TLiteral<"GET">, Type.TLiteral<"POST">, Type.TLiteral<"PUT">, Type.TLiteral<"PATCH">, Type.TLiteral<"DELETE">]>;
export type RouteMethod = Static<typeof RouteMethod>;
/** Route eines Addons unter `/api/v1/addons/<id>/routes<path>`; `:name` ist ein Parameter */
export declare const RouteDecl: Type.TObject<{
    method: Type.TUnion<[Type.TLiteral<"GET">, Type.TLiteral<"POST">, Type.TLiteral<"PUT">, Type.TLiteral<"PATCH">, Type.TLiteral<"DELETE">]>;
    path: Type.TString;
    scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
}>;
export type RouteDecl = Static<typeof RouteDecl>;
/** Erste Nachricht des Cores: alles, was das Addon zum Start braucht */
export declare const AddonInit: Type.TObject<{
    id: Type.TString;
    version: Type.TString;
    dataDir: Type.TString;
    settings: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
    logLevel: Type.TUnion<[Type.TLiteral<"info">, Type.TLiteral<"debug">]>;
    clock: Type.TObject<{
        now: Type.TNumber;
        timeScale: Type.TNumber;
    }>;
}>;
export type AddonInit = Static<typeof AddonInit>;
export declare const AddonReady: Type.TObject<{
    routes: Type.TArray<Type.TObject<{
        method: Type.TUnion<[Type.TLiteral<"GET">, Type.TLiteral<"POST">, Type.TLiteral<"PUT">, Type.TLiteral<"PATCH">, Type.TLiteral<"DELETE">]>;
        path: Type.TString;
        scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
    }>>;
}>;
export type AddonReady = Static<typeof AddonReady>;
export declare const HttpRequest: Type.TObject<{
    method: Type.TUnion<[Type.TLiteral<"GET">, Type.TLiteral<"POST">, Type.TLiteral<"PUT">, Type.TLiteral<"PATCH">, Type.TLiteral<"DELETE">]>;
    /** Pfad der Route (Muster), z. B. `/items/:id` */
    route: Type.TString;
    path: Type.TString;
    params: Type.TRecord<"^.*$", Type.TString>;
    query: Type.TRecord<"^.*$", Type.TString>;
    body: Type.TOptional<Type.TUnknown>;
}>;
export type HttpRequest = Static<typeof HttpRequest>;
export declare const HttpResponse: Type.TObject<{
    status: Type.TInteger;
    body: Type.TOptional<Type.TUnknown>;
}>;
export type HttpResponse = Static<typeof HttpResponse>;
export declare const LogEvent: Type.TObject<{
    level: Type.TUnion<[Type.TLiteral<"debug">, Type.TLiteral<"info">, Type.TLiteral<"warn">, Type.TLiteral<"error">]>;
    msg: Type.TString;
    fields: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
}>;
export type LogEvent = Static<typeof LogEvent>;
/** Beschreibung einer Methode oder eines Ereignisses für den Snapshot `api/rpc.json` */
export interface RpcEntry {
    params: TSchema;
    result?: TSchema;
    description: string;
}
/** Methoden und Ereignisse nach Richtung; die Tabelle ist Teil der versionierten Addon-API */
export declare const RPC_METHODS: {
    /** Anfragen des Addons an den Core */
    readonly core: {
        readonly "kv.get": {
            readonly params: Type.TObject<{
                key: Type.TString;
            }>;
            readonly result: Type.TObject<{
                value: Type.TOptional<Type.TUnknown>;
            }>;
            readonly description: "Read a value of the addon KV store";
        };
        readonly "kv.set": {
            readonly params: Type.TObject<{
                key: Type.TString;
                value: Type.TUnknown;
            }>;
            readonly result: Type.TObject<{}>;
            readonly description: "Write a value (max. 1 MB per addon)";
        };
        readonly "kv.delete": {
            readonly params: Type.TObject<{
                key: Type.TString;
            }>;
            readonly result: Type.TObject<{}>;
            readonly description: "Delete a value";
        };
        readonly "core.location": {
            readonly params: Type.TObject<{}>;
            readonly result: Type.TObject<{
                lat: Type.TUnion<[Type.TNumber, Type.TNull]>;
                lon: Type.TUnion<[Type.TNumber, Type.TNull]>;
                timezone: Type.TString;
            }>;
            readonly description: "Location and time zone from the system settings; latitude and longitude only with permissions.location \"read\", otherwise null";
        };
        readonly "history.query": {
            readonly params: Type.TObject<{
                key: Type.TString;
                from: Type.TNumber;
                to: Type.TNumber;
                resolution: Type.TUnion<[Type.TLiteral<"15m">, Type.TLiteral<"1d">]>;
            }>;
            readonly result: Type.TObject<{
                resolution: Type.TString;
                series: Type.TArray<Type.TObject<{
                    key: Type.TString;
                    points: Type.TArray<Type.TObject<{
                        ts: Type.TNumber;
                        avg: Type.TUnion<[Type.TNumber, Type.TNull]>;
                        min: Type.TUnion<[Type.TNumber, Type.TNull]>;
                        max: Type.TUnion<[Type.TNumber, Type.TNull]>;
                        energy: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    }>>;
                }>>;
            }>;
            readonly description: "Aggregated history series (15m or 1d, at most 31 days), read only";
        };
        readonly "history.import": {
            readonly params: Type.TObject<{
                quarters: Type.TOptional<Type.TArray<Type.TObject<{
                    key: Type.TString;
                    ts: Type.TInteger;
                    energy: Type.TNumber;
                }>>>;
                days: Type.TOptional<Type.TArray<Type.TObject<{
                    key: Type.TString;
                    day: Type.TString;
                    importWh: Type.TNumber;
                    exportWh: Type.TNumber;
                    cost: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
                }>>>;
                sessions: Type.TOptional<Type.TArray<Type.TObject<{
                    id: Type.TString;
                    consumer: Type.TString;
                    start: Type.TNumber;
                    end: Type.TNumber;
                    energy: Type.TNumber;
                    solar: Type.TNumber;
                    cost: Type.TUnion<[Type.TNumber, Type.TNull]>;
                }>>>;
            }>;
            readonly result: Type.TObject<{
                written: Type.TObject<{
                    quarters: Type.TInteger;
                    days: Type.TInteger;
                    sessions: Type.TInteger;
                }>;
                skipped: Type.TObject<{
                    quarters: Type.TInteger;
                    days: Type.TInteger;
                    sessions: Type.TInteger;
                }>;
            }>;
            readonly description: "Write 15m energy, daily energy and sessions (permissions.history: write); existing rows are skipped";
        };
        readonly "events.subscribe": {
            readonly params: Type.TObject<{
                patterns: Type.TArray<Type.TString>;
            }>;
            readonly result: Type.TObject<{}>;
            readonly description: "Replace the event subscription (names, prefix.* or *); events arrive as event";
        };
        readonly "events.emit": {
            readonly params: Type.TObject<{
                name: Type.TString;
                text: Type.TObject<{
                    key: Type.TString;
                    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                }>;
                data: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
                assets: Type.TOptional<Type.TArray<Type.TString>>;
            }>;
            readonly result: Type.TObject<{}>;
            readonly description: "Send an own event; the core prefixes the name with <addon-id>.";
        };
        readonly "notifications.status": {
            readonly params: Type.TObject<{
                channels: Type.TInteger;
            }>;
            readonly result: Type.TObject<{}>;
            readonly description: "This addon delivers notifications and respects VoltgateEvent.notify; channels = how many of its channels accept device notifications (report after start and on every change)";
        };
        readonly "i18n.translate": {
            readonly params: Type.TObject<{
                lang: Type.TString;
                texts: Type.TArray<Type.TObject<{
                    key: Type.TString;
                    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                }>>;
            }>;
            readonly result: Type.TObject<{
                texts: Type.TArray<Type.TString>;
            }>;
            readonly description: "Translate texts of all namespaces (core and addons) into a language";
        };
    };
    /** Anfragen des Cores an das Addon */
    readonly addon: {
        readonly "http.request": {
            readonly params: Type.TObject<{
                method: Type.TUnion<[Type.TLiteral<"GET">, Type.TLiteral<"POST">, Type.TLiteral<"PUT">, Type.TLiteral<"PATCH">, Type.TLiteral<"DELETE">]>;
                /** Pfad der Route (Muster), z. B. `/items/:id` */
                route: Type.TString;
                path: Type.TString;
                params: Type.TRecord<"^.*$", Type.TString>;
                query: Type.TRecord<"^.*$", Type.TString>;
                body: Type.TOptional<Type.TUnknown>;
            }>;
            readonly result: Type.TObject<{
                status: Type.TInteger;
                body: Type.TOptional<Type.TUnknown>;
            }>;
            readonly description: "Request to a declared route";
        };
        readonly stop: {
            readonly params: Type.TObject<{}>;
            readonly result: Type.TObject<{}>;
            readonly description: "Stop gracefully before the worker is terminated";
        };
        readonly "device.configure": {
            readonly params: Type.TObject<{
                id: Type.TString;
                type: Type.TString;
                config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
                provides: Type.TArray<Type.TString>;
            }>;
            readonly result: Type.TObject<{}>;
            readonly description: "Create or recreate a device and start it (also after a restart); provides = what the connection can do";
        };
        readonly "device.remove": {
            readonly params: Type.TObject<{
                id: Type.TString;
            }>;
            readonly result: Type.TObject<{}>;
            readonly description: "Stop and forget a device (deleted or disabled)";
        };
        readonly "device.command": {
            readonly params: Type.TObject<{
                id: Type.TString;
                capability: Type.TString;
                name: Type.TString;
                args: Type.TRecord<"^.*$", Type.TUnknown>;
            }>;
            readonly result: Type.TObject<{}>;
            readonly description: "Execute a command; the core waits for the reported state";
        };
        readonly "device.test": {
            readonly params: Type.TObject<{
                type: Type.TString;
                config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
                provides: Type.TArray<Type.TString>;
            }>;
            readonly result: Type.TObject<{
                ok: Type.TBoolean;
                message: Type.TObject<{
                    key: Type.TString;
                    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>>;
                }>;
                details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
                provides: Type.TOptional<Type.TArray<Type.TString>>;
                model: Type.TOptional<Type.TString>;
                identity: Type.TOptional<Type.TString>;
            }>;
            readonly description: "Test a config without saving it; provides = those of the type, the result names what the device can do";
        };
        readonly "discover.identify": {
            readonly params: Type.TObject<{
                name: Type.TString;
                type: Type.TString;
                host: Type.TString;
                addresses: Type.TArray<Type.TString>;
                port: Type.TInteger;
                txt: Type.TRecord<"^.*$", Type.TString>;
            }>;
            readonly result: Type.TObject<{
                device: Type.TUnion<[Type.TObject<{
                    type: Type.TString;
                    name: Type.TString;
                    host: Type.TString;
                    mac: Type.TOptional<Type.TString>;
                    config: Type.TRecord<"^.*$", Type.TUnknown>;
                    details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>>;
                }>, Type.TNull]>;
            }>;
            readonly description: "Identify an mDNS service of a type from discovery.mdns (null: not a device); type arrives in lower case";
        };
        readonly "discover.scan": {
            readonly params: Type.TObject<{}>;
            readonly result: Type.TObject<{
                devices: Type.TArray<Type.TObject<{
                    type: Type.TString;
                    name: Type.TString;
                    host: Type.TString;
                    mac: Type.TOptional<Type.TString>;
                    config: Type.TRecord<"^.*$", Type.TUnknown>;
                    details: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber]>>>;
                }>>;
            }>;
            readonly description: "Search the network by own means (discovery.scan)";
        };
        readonly "strategy.evaluate": {
            readonly params: Type.TObject<{
                strategy: Type.TString;
                image: Type.TObject<{
                    ts: Type.TNumber;
                    timezone: Type.TString;
                    dryRun: Type.TBoolean;
                    nodes: Type.TArray<Type.TObject<{
                        id: Type.TString;
                        type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
                        name: Type.TString;
                        parent: Type.TUnion<[Type.TString, Type.TNull]>;
                        capability: Type.TUnion<[Type.TString, Type.TNull]>;
                        readings: Type.TRecord<"^.*$", Type.TObject<{
                            value: Type.TUnknown;
                            quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
                            ts: Type.TNumber;
                        }>>;
                        settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
                    }>>;
                    consumers: Type.TArray<Type.TObject<{
                        id: Type.TString;
                        kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
                        priority: Type.TInteger;
                        mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
                        on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
                        power: Type.TUnion<[Type.TNumber, Type.TNull]>;
                        reachable: Type.TBoolean;
                        charger: Type.TOptional<Type.TUnion<[Type.TObject<{
                            phases: Type.TInteger;
                            minPower: Type.TNumber;
                            maxPower: Type.TNumber;
                        }>, Type.TNull]>>;
                    }>>;
                    tariff: Type.TUnion<[Type.TObject<{
                        slots: Type.TArray<Type.TObject<{
                            start: Type.TNumber;
                            end: Type.TNumber;
                            value: Type.TNumber;
                        }>>;
                        currency: Type.TUnion<[Type.TString, Type.TNull]>;
                    }>, Type.TNull]>;
                    forecast: Type.TUnion<[Type.TObject<{
                        slots: Type.TArray<Type.TObject<{
                            start: Type.TNumber;
                            end: Type.TNumber;
                            value: Type.TNumber;
                        }>>;
                        remainingToday: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    }>, Type.TNull]>;
                }>;
                targets: Type.TArray<Type.TObject<{
                    node: Type.TString;
                    type: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>;
                    config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
                }>>;
                now: Type.TNumber;
            }>;
            readonly result: Type.TObject<{
                directives: Type.TArray<Type.TUnknown>;
            }>;
            readonly description: "Directives of a strategy for its enabled targets (every cycle, timeout 2 s)";
        };
        readonly "strategy.outlook": {
            readonly params: Type.TObject<{
                strategy: Type.TString;
                target: Type.TObject<{
                    node: Type.TString;
                    type: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>;
                    config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
                }>;
                image: Type.TObject<{
                    ts: Type.TNumber;
                    timezone: Type.TString;
                    dryRun: Type.TBoolean;
                    nodes: Type.TArray<Type.TObject<{
                        id: Type.TString;
                        type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
                        name: Type.TString;
                        parent: Type.TUnion<[Type.TString, Type.TNull]>;
                        capability: Type.TUnion<[Type.TString, Type.TNull]>;
                        readings: Type.TRecord<"^.*$", Type.TObject<{
                            value: Type.TUnknown;
                            quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
                            ts: Type.TNumber;
                        }>>;
                        settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
                    }>>;
                    consumers: Type.TArray<Type.TObject<{
                        id: Type.TString;
                        kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
                        priority: Type.TInteger;
                        mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
                        on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
                        power: Type.TUnion<[Type.TNumber, Type.TNull]>;
                        reachable: Type.TBoolean;
                        charger: Type.TOptional<Type.TUnion<[Type.TObject<{
                            phases: Type.TInteger;
                            minPower: Type.TNumber;
                            maxPower: Type.TNumber;
                        }>, Type.TNull]>>;
                    }>>;
                    tariff: Type.TUnion<[Type.TObject<{
                        slots: Type.TArray<Type.TObject<{
                            start: Type.TNumber;
                            end: Type.TNumber;
                            value: Type.TNumber;
                        }>>;
                        currency: Type.TUnion<[Type.TString, Type.TNull]>;
                    }>, Type.TNull]>;
                    forecast: Type.TUnion<[Type.TObject<{
                        slots: Type.TArray<Type.TObject<{
                            start: Type.TNumber;
                            end: Type.TNumber;
                            value: Type.TNumber;
                        }>>;
                        remainingToday: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    }>, Type.TNull]>;
                }>;
                now: Type.TNumber;
            }>;
            readonly result: Type.TObject<{
                slots: Type.TArray<Type.TObject<{
                    start: Type.TNumber;
                    end: Type.TNumber;
                    kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
                    value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
                }>>;
                note: Type.TUnion<[Type.TObject<{
                    key: Type.TString;
                    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                }>, Type.TNull]>;
                deadline: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
                storage: Type.TOptional<Type.TUnion<[Type.TObject<{
                    soc: Type.TArray<Type.TObject<{
                        ts: Type.TNumber;
                        value: Type.TNumber;
                    }>>;
                    reserveSoc: Type.TNumber;
                    chargePowerW: Type.TNumber;
                    gridWh: Type.TNumber;
                    demandWh: Type.TNumber;
                    pvWh: Type.TNumber;
                    targetSoc: Type.TUnion<[Type.TNumber, Type.TNull]>;
                    holdMs: Type.TNumber;
                    nextChargeAt: Type.TUnion<[Type.TNumber, Type.TNull]>;
                }>, Type.TNull]>>;
            }>;
            readonly description: "Optional: planned times and short info of a strategy for one saved or draft target over the next 24 h (on request, timeout 2 s), computed from target.config without changing state; without Strategy.outlook the runtime answers unknown-method";
        };
    };
    /** Ereignisse vom Addon an den Core */
    readonly coreEvents: {
        readonly ready: {
            readonly params: Type.TObject<{
                routes: Type.TArray<Type.TObject<{
                    method: Type.TUnion<[Type.TLiteral<"GET">, Type.TLiteral<"POST">, Type.TLiteral<"PUT">, Type.TLiteral<"PATCH">, Type.TLiteral<"DELETE">]>;
                    path: Type.TString;
                    scope: Type.TUnion<[Type.TLiteral<"read">, Type.TLiteral<"control">, Type.TLiteral<"admin">]>;
                }>>;
            }>;
            readonly description: "Addon started; routes are declared";
        };
        readonly log: {
            readonly params: Type.TObject<{
                level: Type.TUnion<[Type.TLiteral<"debug">, Type.TLiteral<"info">, Type.TLiteral<"warn">, Type.TLiteral<"error">]>;
                msg: Type.TString;
                fields: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
            }>;
            readonly description: "Log line with addon=<id>";
        };
        readonly fatal: {
            readonly params: Type.TObject<{
                message: Type.TString;
            }>;
            readonly description: "Start failed; the addon exits";
        };
        readonly "datapoints.publish": {
            readonly params: Type.TObject<{
                device: Type.TString;
                capability: Type.TString;
                values: Type.TRecord<"^.*$", Type.TUnknown>;
                ts: Type.TNumber;
            }>;
            readonly description: "New values (all or some datapoints of a capability), time of the reading";
        };
        readonly "device.status": {
            readonly params: Type.TObject<{
                device: Type.TString;
                state: Type.TUnion<[Type.TLiteral<"ok">, Type.TLiteral<"error">]>;
                message: Type.TUnion<[Type.TString, Type.TNull]>;
            }>;
            readonly description: "Device reachable (ok) or not (error, datapoints get quality error)";
        };
        readonly "device.identity": {
            readonly params: Type.TObject<{
                device: Type.TString;
                identity: Type.TString;
            }>;
            readonly description: "Fixed identity the device reports (MAC, serial); the core compares it with the stored one";
        };
    };
    /** Ereignisse vom Core an das Addon */
    readonly addonEvents: {
        readonly init: {
            readonly params: Type.TObject<{
                id: Type.TString;
                version: Type.TString;
                dataDir: Type.TString;
                settings: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
                logLevel: Type.TUnion<[Type.TLiteral<"info">, Type.TLiteral<"debug">]>;
                clock: Type.TObject<{
                    now: Type.TNumber;
                    timeScale: Type.TNumber;
                }>;
            }>;
            readonly description: "First message after start";
        };
        readonly "settings.changed": {
            readonly params: Type.TObject<{
                values: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
            }>;
            readonly description: "Settings were saved";
        };
        readonly "upload.received": {
            readonly params: Type.TObject<{
                path: Type.TString;
                name: Type.TString;
                size: Type.TInteger;
            }>;
            readonly description: "File uploaded to dataDir/uploads";
        };
        readonly "clock.sync": {
            readonly params: Type.TObject<{
                now: Type.TNumber;
                timeScale: Type.TNumber;
            }>;
            readonly description: "Current core time";
        };
        readonly event: {
            readonly params: Type.TObject<{
                event: Type.TString;
                source: Type.TString;
                ts: Type.TNumber;
                text: Type.TObject<{
                    key: Type.TString;
                    params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
                }>;
                data: Type.TRecord<"^.*$", Type.TUnknown>;
                assets: Type.TOptional<Type.TArray<Type.TString>>;
                notify: Type.TOptional<Type.TBoolean>;
            }>;
            readonly description: "Event matching the subscription (events.subscribe)";
        };
        readonly "log.level": {
            readonly params: Type.TObject<{
                level: Type.TUnion<[Type.TLiteral<"info">, Type.TLiteral<"debug">]>;
            }>;
            readonly description: "Log level of the core changed; debug lines are dropped in the worker at info";
        };
    };
};

// ── schema/settings-schema.d.ts ──
import Type, { type Static } from "typebox";
/** Schlüssel eines Felds oder einer Gruppe */
export declare const SETTING_KEY_PATTERN = "^[a-zA-Z][a-zA-Z0-9_]{0,39}$";
/** Höchstzahl an Feldern pro Schema */
export declare const MAX_SETTING_FIELDS = 100;
/** i18n-Schlüssel mit Namensraum, z. B. `hello-worker.settings.greeting` */
export declare const I18nKey: Type.TString;
export type I18nKey = Static<typeof I18nKey>;
/** Feld nur sichtbar, wenn `field` gleich `equals` ist bzw. in `in` liegt (ohne beides: gesetzt) */
export declare const VisibleIf: Type.TObject<{
    field: Type.TString;
    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
}>;
export type VisibleIf = Static<typeof VisibleIf>;
/**
 * Zufälliger Wert, den das Formular in ein leeres Feld einträgt und auf Knopfdruck neu erzeugt:
 * übersetztes `prefix` plus `length` Zeichen aus a–z und 0–9 (z. B. ein ntfy-Thema)
 */
export declare const GenerateOption: Type.TObject<{
    prefix: Type.TOptional<Type.TString>;
    length: Type.TInteger;
}>;
export type GenerateOption = Static<typeof GenerateOption>;
export declare const StringField: Type.TObject<{
    default: Type.TOptional<Type.TString>;
    minLength: Type.TOptional<Type.TInteger>;
    maxLength: Type.TOptional<Type.TInteger>;
    pattern: Type.TOptional<Type.TString>;
    generate: Type.TOptional<Type.TObject<{
        prefix: Type.TOptional<Type.TString>;
        length: Type.TInteger;
    }>>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"string">;
}>;
export declare const NumberField: Type.TObject<{
    default: Type.TOptional<Type.TNumber>;
    unit: Type.TOptional<Type.TString>;
    min: Type.TOptional<Type.TNumber>;
    max: Type.TOptional<Type.TNumber>;
    step: Type.TOptional<Type.TNumber>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"number">;
}>;
/**
 * Ja/Nein; `display: "chip"` zeigt einen Chip statt eines Schalters, aufeinanderfolgende Chips
 * stehen in einer Zeile (z. B. Wochentage)
 */
export declare const BooleanField: Type.TObject<{
    default: Type.TOptional<Type.TBoolean>;
    display: Type.TOptional<Type.TLiteral<"chip">>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"boolean">;
}>;
export declare const SelectOption: Type.TObject<{
    value: Type.TString;
    label: Type.TString;
}>;
export declare const SelectField: Type.TObject<{
    options: Type.TArray<Type.TObject<{
        value: Type.TString;
        label: Type.TString;
    }>>;
    default: Type.TOptional<Type.TString>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"select">;
}>;
/** Wird verschlüsselt gespeichert und in API-Antworten als `{"set": true}` maskiert */
export declare const SecretField: Type.TObject<{
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"secret">;
}>;
/** Hostname, IPv4 oder IPv6 ohne Schema und Port */
export declare const HostField: Type.TObject<{
    default: Type.TOptional<Type.TString>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"host">;
}>;
/** Dauer in Sekunden */
export declare const DurationField: Type.TObject<{
    default: Type.TOptional<Type.TNumber>;
    min: Type.TOptional<Type.TNumber>;
    max: Type.TOptional<Type.TNumber>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"duration">;
}>;
export declare const ListItemType: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
export declare const ListField: Type.TObject<{
    item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
    default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
    maxItems: Type.TOptional<Type.TInteger>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"list">;
}>;
/** Verweis auf ein Gerät mit der geforderten Capability (Wert: Geräte-ID; ab Phase 3 befüllt) */
export declare const DeviceRefField: Type.TObject<{
    capability: Type.TString;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"deviceRef">;
}>;
/** Knotentypen, auf die `nodeRef` verweisen kann */
export declare const NODE_REF_TYPES: readonly ["consumer", "storage", "producer", "circuit"];
/**
 * Verweis auf Knoten des Anlagenbaums vom Typ `nodeType` (Wert: Knoten-ID, mit `multiple` eine
 * Liste); der Core prüft beim Speichern, ob die Knoten existieren
 */
export declare const NodeRefField: Type.TObject<{
    nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
    multiple: Type.TOptional<Type.TBoolean>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"nodeRef">;
}>;
export declare const SettingField: Type.TUnion<[Type.TObject<{
    default: Type.TOptional<Type.TString>;
    minLength: Type.TOptional<Type.TInteger>;
    maxLength: Type.TOptional<Type.TInteger>;
    pattern: Type.TOptional<Type.TString>;
    generate: Type.TOptional<Type.TObject<{
        prefix: Type.TOptional<Type.TString>;
        length: Type.TInteger;
    }>>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"string">;
}>, Type.TObject<{
    default: Type.TOptional<Type.TNumber>;
    unit: Type.TOptional<Type.TString>;
    min: Type.TOptional<Type.TNumber>;
    max: Type.TOptional<Type.TNumber>;
    step: Type.TOptional<Type.TNumber>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"number">;
}>, Type.TObject<{
    default: Type.TOptional<Type.TBoolean>;
    display: Type.TOptional<Type.TLiteral<"chip">>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"boolean">;
}>, Type.TObject<{
    options: Type.TArray<Type.TObject<{
        value: Type.TString;
        label: Type.TString;
    }>>;
    default: Type.TOptional<Type.TString>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"select">;
}>, Type.TObject<{
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"secret">;
}>, Type.TObject<{
    default: Type.TOptional<Type.TString>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"host">;
}>, Type.TObject<{
    default: Type.TOptional<Type.TNumber>;
    min: Type.TOptional<Type.TNumber>;
    max: Type.TOptional<Type.TNumber>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"duration">;
}>, Type.TObject<{
    item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
    default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
    maxItems: Type.TOptional<Type.TInteger>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"list">;
}>, Type.TObject<{
    capability: Type.TString;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"deviceRef">;
}>, Type.TObject<{
    nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
    multiple: Type.TOptional<Type.TBoolean>;
    key: Type.TString;
    label: Type.TString;
    help: Type.TOptional<Type.TString>;
    group: Type.TOptional<Type.TString>;
    advanced: Type.TOptional<Type.TBoolean>;
    required: Type.TOptional<Type.TBoolean>;
    visibleIf: Type.TOptional<Type.TObject<{
        field: Type.TString;
        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
    }>>;
    type: Type.TLiteral<"nodeRef">;
}>]>;
export type SettingField = Static<typeof SettingField>;
export type SettingFieldType = SettingField["type"];
export declare const SettingGroup: Type.TObject<{
    id: Type.TString;
    label: Type.TString;
}>;
export type SettingGroup = Static<typeof SettingGroup>;
export declare const SettingsSchema: Type.TObject<{
    groups: Type.TOptional<Type.TArray<Type.TObject<{
        id: Type.TString;
        label: Type.TString;
    }>>>;
    fields: Type.TArray<Type.TUnion<[Type.TObject<{
        default: Type.TOptional<Type.TString>;
        minLength: Type.TOptional<Type.TInteger>;
        maxLength: Type.TOptional<Type.TInteger>;
        pattern: Type.TOptional<Type.TString>;
        generate: Type.TOptional<Type.TObject<{
            prefix: Type.TOptional<Type.TString>;
            length: Type.TInteger;
        }>>;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"string">;
    }>, Type.TObject<{
        default: Type.TOptional<Type.TNumber>;
        unit: Type.TOptional<Type.TString>;
        min: Type.TOptional<Type.TNumber>;
        max: Type.TOptional<Type.TNumber>;
        step: Type.TOptional<Type.TNumber>;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"number">;
    }>, Type.TObject<{
        default: Type.TOptional<Type.TBoolean>;
        display: Type.TOptional<Type.TLiteral<"chip">>;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"boolean">;
    }>, Type.TObject<{
        options: Type.TArray<Type.TObject<{
            value: Type.TString;
            label: Type.TString;
        }>>;
        default: Type.TOptional<Type.TString>;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"select">;
    }>, Type.TObject<{
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"secret">;
    }>, Type.TObject<{
        default: Type.TOptional<Type.TString>;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"host">;
    }>, Type.TObject<{
        default: Type.TOptional<Type.TNumber>;
        min: Type.TOptional<Type.TNumber>;
        max: Type.TOptional<Type.TNumber>;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"duration">;
    }>, Type.TObject<{
        item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
        default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
        maxItems: Type.TOptional<Type.TInteger>;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"list">;
    }>, Type.TObject<{
        capability: Type.TString;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"deviceRef">;
    }>, Type.TObject<{
        nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
        multiple: Type.TOptional<Type.TBoolean>;
        key: Type.TString;
        label: Type.TString;
        help: Type.TOptional<Type.TString>;
        group: Type.TOptional<Type.TString>;
        advanced: Type.TOptional<Type.TBoolean>;
        required: Type.TOptional<Type.TBoolean>;
        visibleIf: Type.TOptional<Type.TObject<{
            field: Type.TString;
            equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
            in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
        }>>;
        type: Type.TLiteral<"nodeRef">;
    }>]>>;
}>;
export type SettingsSchema = Static<typeof SettingsSchema>;
/** Wert eines Felds; `null` heißt „nicht gesetzt“ */
export declare const SettingValue: Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>;
export type SettingValue = Static<typeof SettingValue>;
export declare const SettingValues: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
export type SettingValues = Static<typeof SettingValues>;

// ── schema/site-nodes.d.ts ──
import type { NodeType } from "./site.js";
/** Capabilities, über die ein Knoten an sein Gerät angebunden werden darf */
export declare const NODE_CAPABILITIES: Readonly<Record<NodeType, readonly string[]>>;
/**
 * Capabilities ohne Knoten: Sie gelten für die ganze Anlage, sobald ein aktives Gerät sie liefert
 * (z. B. der Tarif), und zählen so auch für `requires` von Views
 */
export declare const SITE_WIDE_CAPABILITIES: readonly string[];
/** Wetterlagen von `weather@1`, herstellerneutral; ein unbekannter Code lässt `condition` weg */
export declare const WEATHER_CONDITIONS: readonly ["clear", "mostly-clear", "partly-cloudy", "overcast", "fog", "drizzle", "rain", "showers", "snow", "thunderstorm"];
export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

// ── schema/site.d.ts ──
import Type, { type Static } from "typebox";
/** Kennung eines Knotens: Kleinbuchstaben, Ziffern und `-` */
export declare const NODE_ID_PATTERN = "^[a-z0-9][a-z0-9-]{0,62}$";
export declare const NodeId: Type.TString;
export declare const NodeType: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
export type NodeType = Static<typeof NodeType>;
/** Grenzen eines Stromkreises bzw. des Netzanschlusses (Hauptsicherung) */
export declare const CircuitSettings: Type.TObject<{
    maxCurrent: Type.TOptional<Type.TNumber>;
    maxPower: Type.TOptional<Type.TNumber>;
}>;
export type CircuitSettings = Static<typeof CircuitSettings>;
/**
 * Speicher: unterhalb von `priorityUntilSoc` [%] (Standard 50) hat die Batterie Vorrang; solange ein
 * Verbraucher aus `holdWhile` läuft, hält der Core den Speicher (→ ADR-039); mit `keepReserve` lädt er
 * ihn unter der Reserve aus dem Netz nach (→ ADR-015). Kapazität, Reserve und Ladeleistung sind Eigenschaften des Speichers für Strategien (`storageOf` im SDK). Prüfung und
 * Formular über `STORAGE_SETTINGS_SCHEMA`.
 */
export declare const StorageSettings: Type.TObject<{
    priorityUntilSoc: Type.TOptional<Type.TNumber>;
    holdWhile: Type.TOptional<Type.TArray<Type.TString>>;
    /** Nutzbare Kapazität [kWh]; ohne Feld `battery@1/capacity` */
    capacity: Type.TOptional<Type.TNumber>;
    /** Entladegrenze [%]; ohne Feld `battery@1/reserveSoc`, sonst 10 */
    reserveSoc: Type.TOptional<Type.TNumber>;
    /** Reserve aus dem Netz halten (Standard aus) */
    keepReserve: Type.TOptional<Type.TBoolean>;
    /** Ladeleistung aus dem Netz [W], Startwert bis zum gelernten Wert (Standard 3000) */
    chargePower: Type.TOptional<Type.TNumber>;
    /** Phasen des Netzanschlusses; ohne Feld `battery@1/phases`, sonst 1 */
    phases: Type.TOptional<Type.TUnion<[Type.TLiteral<"1">, Type.TLiteral<"3">]>>;
}>;
export type StorageSettings = Static<typeof StorageSettings>;
export declare const SiteNode: Type.TObject<{
    id: Type.TString;
    type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
    name: Type.TString;
    /** `null` nur beim Netz (Wurzel) */
    parent: Type.TUnion<[Type.TString, Type.TNull]>;
    device: Type.TOptional<Type.TString>;
    capability: Type.TOptional<Type.TString>;
    settings: Type.TRecord<"^.*$", Type.TUnknown>;
}>;
export type SiteNode = Static<typeof SiteNode>;
/** Abgeleiteter Baum aus Geräten, Stromkreisen und Netzgrenzen (nur lesen) */
export declare const Site: Type.TObject<{
    nodes: Type.TArray<Type.TObject<{
        id: Type.TString;
        type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
        name: Type.TString;
        /** `null` nur beim Netz (Wurzel) */
        parent: Type.TUnion<[Type.TString, Type.TNull]>;
        device: Type.TOptional<Type.TString>;
        capability: Type.TOptional<Type.TString>;
        settings: Type.TRecord<"^.*$", Type.TUnknown>;
    }>>;
}>;
export type Site = Static<typeof Site>;
/** Aktueller Wert eines Knotens; Leistung mit Vorzeichen laut docs/capabilities.md */
export declare const LiveNode: Type.TObject<{
    id: Type.TString;
    type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
    name: Type.TString;
    parent: Type.TUnion<[Type.TString, Type.TNull]>;
    power: Type.TUnion<[Type.TNumber, Type.TNull]>;
    soc: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
    quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
}>;
export type LiveNode = Static<typeof LiveNode>;
/**
 * Werte der Anlage; `home` = Netz + PV + Batterie − Summe der Verbraucher mit gutem Wert (die übrigen
 * stecken im Haus). `null`, solange Netz, ein Erzeuger oder ein Speicher keinen guten Wert hat; ein
 * Erzeuger, der unter 50 W ausfällt, zählt als 0 W (`liveHome` im SDK).
 */
export declare const SiteLive: Type.TObject<{
    ts: Type.TNumber;
    home: Type.TUnion<[Type.TNumber, Type.TNull]>;
    nodes: Type.TArray<Type.TObject<{
        id: Type.TString;
        type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
        name: Type.TString;
        parent: Type.TUnion<[Type.TString, Type.TNull]>;
        power: Type.TUnion<[Type.TNumber, Type.TNull]>;
        soc: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
        quality: Type.TUnion<[Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>, Type.TNull]>;
    }>>;
}>;
export type SiteLive = Static<typeof SiteLive>;

// ── schema/strategy.d.ts ──
import Type, { type Static } from "typebox";
/** Wert eines Datenpunkts im Abbild */
export declare const ImageReading: Type.TObject<{
    value: Type.TUnknown;
    quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
    ts: Type.TNumber;
}>;
export type ImageReading = Static<typeof ImageReading>;
/** Knoten mit seinen Werten nach `<capability>/<key>`, z. B. `battery@1/soc` */
export declare const ImageNode: Type.TObject<{
    id: Type.TString;
    type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
    name: Type.TString;
    parent: Type.TUnion<[Type.TString, Type.TNull]>;
    capability: Type.TUnion<[Type.TString, Type.TNull]>;
    readings: Type.TRecord<"^.*$", Type.TObject<{
        value: Type.TUnknown;
        quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
        ts: Type.TNumber;
    }>>;
    /**
     * Nur Speicher: gespeicherte Einstellungen (`StorageSettings`, roh); lesen über `storageOf`. Fehlt
     * bei Cores vor Plattform-API `1.0.0-beta.64`
     */
    settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
}>;
export type ImageNode = Static<typeof ImageNode>;
/**
 * Wirksame Grenzen einer Wallbox, mit denen die Regelung rechnet: aktuelle Phasen, Mindest- und
 * Höchstleistung in W (inklusive `minPower`/`maxPower` des Verbrauchers)
 */
export declare const ImageCharger: Type.TObject<{
    phases: Type.TInteger;
    minPower: Type.TNumber;
    maxPower: Type.TNumber;
}>;
export type ImageCharger = Static<typeof ImageCharger>;
/** Zustand eines geregelten Verbrauchers zu Zyklusbeginn */
export declare const ImageConsumer: Type.TObject<{
    id: Type.TString;
    kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
    priority: Type.TInteger;
    mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
    on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
    power: Type.TUnion<[Type.TNumber, Type.TNull]>;
    reachable: Type.TBoolean;
    /** Fehlt bei Cores vor `1.0.0-beta.51`; `null` für andere Verbraucher und nicht erreichbare Wallboxen */
    charger: Type.TOptional<Type.TUnion<[Type.TObject<{
        phases: Type.TInteger;
        minPower: Type.TNumber;
        maxPower: Type.TNumber;
    }>, Type.TNull]>>;
}>;
export type ImageConsumer = Static<typeof ImageConsumer>;
/** Slot einer Zeitreihe (`tariff.prices@1`: `price` in ct/kWh, `forecast.pv@1`: `power` in W) */
export declare const ImageSlot: Type.TObject<{
    start: Type.TNumber;
    end: Type.TNumber;
    value: Type.TNumber;
}>;
export type ImageSlot = Static<typeof ImageSlot>;
/**
 * Schreibgeschützte Teilmenge des Prozessabbilds für Strategien: Knoten mit Werten und Qualität,
 * Tarif und PV-Prognose (erstes Gerät mit der Capability, Slots aufsteigend) und Verbraucher
 */
export declare const StrategyImage: Type.TObject<{
    ts: Type.TNumber;
    timezone: Type.TString;
    dryRun: Type.TBoolean;
    nodes: Type.TArray<Type.TObject<{
        id: Type.TString;
        type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
        name: Type.TString;
        parent: Type.TUnion<[Type.TString, Type.TNull]>;
        capability: Type.TUnion<[Type.TString, Type.TNull]>;
        readings: Type.TRecord<"^.*$", Type.TObject<{
            value: Type.TUnknown;
            quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
            ts: Type.TNumber;
        }>>;
        /**
         * Nur Speicher: gespeicherte Einstellungen (`StorageSettings`, roh); lesen über `storageOf`. Fehlt
         * bei Cores vor Plattform-API `1.0.0-beta.64`
         */
        settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
    }>>;
    consumers: Type.TArray<Type.TObject<{
        id: Type.TString;
        kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
        priority: Type.TInteger;
        mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
        on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
        power: Type.TUnion<[Type.TNumber, Type.TNull]>;
        reachable: Type.TBoolean;
        /** Fehlt bei Cores vor `1.0.0-beta.51`; `null` für andere Verbraucher und nicht erreichbare Wallboxen */
        charger: Type.TOptional<Type.TUnion<[Type.TObject<{
            phases: Type.TInteger;
            minPower: Type.TNumber;
            maxPower: Type.TNumber;
        }>, Type.TNull]>>;
    }>>;
    tariff: Type.TUnion<[Type.TObject<{
        slots: Type.TArray<Type.TObject<{
            start: Type.TNumber;
            end: Type.TNumber;
            value: Type.TNumber;
        }>>;
        currency: Type.TUnion<[Type.TString, Type.TNull]>;
    }>, Type.TNull]>;
    forecast: Type.TUnion<[Type.TObject<{
        slots: Type.TArray<Type.TObject<{
            start: Type.TNumber;
            end: Type.TNumber;
            value: Type.TNumber;
        }>>;
        remainingToday: Type.TUnion<[Type.TNumber, Type.TNull]>;
    }>, Type.TNull]>;
}>;
export type StrategyImage = Static<typeof StrategyImage>;
/** Aktives Ziel einer Strategie mit Config (Defaults aufgelöst) */
export declare const StrategyTargetInput: Type.TObject<{
    node: Type.TString;
    type: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>;
    config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
}>;
export type StrategyTargetInput = Static<typeof StrategyTargetInput>;
export declare const StrategyEvaluate: Type.TObject<{
    strategy: Type.TString;
    image: Type.TObject<{
        ts: Type.TNumber;
        timezone: Type.TString;
        dryRun: Type.TBoolean;
        nodes: Type.TArray<Type.TObject<{
            id: Type.TString;
            type: Type.TUnion<[Type.TLiteral<"grid">, Type.TLiteral<"producer">, Type.TLiteral<"storage">, Type.TLiteral<"consumer">, Type.TLiteral<"measurement">, Type.TLiteral<"circuit">]>;
            name: Type.TString;
            parent: Type.TUnion<[Type.TString, Type.TNull]>;
            capability: Type.TUnion<[Type.TString, Type.TNull]>;
            readings: Type.TRecord<"^.*$", Type.TObject<{
                value: Type.TUnknown;
                quality: Type.TUnion<[Type.TLiteral<"good">, Type.TLiteral<"stale">, Type.TLiteral<"error">]>;
                ts: Type.TNumber;
            }>>;
            /**
             * Nur Speicher: gespeicherte Einstellungen (`StorageSettings`, roh); lesen über `storageOf`. Fehlt
             * bei Cores vor Plattform-API `1.0.0-beta.64`
             */
            settings: Type.TOptional<Type.TRecord<"^.*$", Type.TUnknown>>;
        }>>;
        consumers: Type.TArray<Type.TObject<{
            id: Type.TString;
            kind: Type.TUnion<[Type.TLiteral<"switch">, Type.TLiteral<"charger">, Type.TLiteral<"meter">]>;
            priority: Type.TInteger;
            mode: Type.TUnion<[Type.TLiteral<"off">, Type.TLiteral<"smart">, Type.TLiteral<"on">]>;
            on: Type.TUnion<[Type.TBoolean, Type.TNull]>;
            power: Type.TUnion<[Type.TNumber, Type.TNull]>;
            reachable: Type.TBoolean;
            /** Fehlt bei Cores vor `1.0.0-beta.51`; `null` für andere Verbraucher und nicht erreichbare Wallboxen */
            charger: Type.TOptional<Type.TUnion<[Type.TObject<{
                phases: Type.TInteger;
                minPower: Type.TNumber;
                maxPower: Type.TNumber;
            }>, Type.TNull]>>;
        }>>;
        tariff: Type.TUnion<[Type.TObject<{
            slots: Type.TArray<Type.TObject<{
                start: Type.TNumber;
                end: Type.TNumber;
                value: Type.TNumber;
            }>>;
            currency: Type.TUnion<[Type.TString, Type.TNull]>;
        }>, Type.TNull]>;
        forecast: Type.TUnion<[Type.TObject<{
            slots: Type.TArray<Type.TObject<{
                start: Type.TNumber;
                end: Type.TNumber;
                value: Type.TNumber;
            }>>;
            remainingToday: Type.TUnion<[Type.TNumber, Type.TNull]>;
        }>, Type.TNull]>;
    }>;
    targets: Type.TArray<Type.TObject<{
        node: Type.TString;
        type: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>;
        config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
    }>>;
    now: Type.TNumber;
}>;
export type StrategyEvaluate = Static<typeof StrategyEvaluate>;
export declare const StrategyEvaluateResult: Type.TObject<{
    directives: Type.TArray<Type.TUnknown>;
}>;
export type StrategyEvaluateResult = Static<typeof StrategyEvaluateResult>;
/** Strategie eines aktiven Addons; `priority` 1 gewinnt bei gleichem Ziel */
export declare const StrategyInfo: Type.TObject<{
    key: Type.TString;
    addon: Type.TString;
    id: Type.TString;
    name: Type.TString;
    description: Type.TUnion<[Type.TString, Type.TNull]>;
    uses: Type.TArray<Type.TString>;
    targets: Type.TArray<Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>>;
    config: Type.TObject<{
        consumer: Type.TOptional<Type.TObject<{
            groups: Type.TOptional<Type.TArray<Type.TObject<{
                id: Type.TString;
                label: Type.TString;
            }>>>;
            fields: Type.TArray<Type.TUnion<[Type.TObject<{
                default: Type.TOptional<Type.TString>;
                minLength: Type.TOptional<Type.TInteger>;
                maxLength: Type.TOptional<Type.TInteger>;
                pattern: Type.TOptional<Type.TString>;
                generate: Type.TOptional<Type.TObject<{
                    prefix: Type.TOptional<Type.TString>;
                    length: Type.TInteger;
                }>>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"string">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                unit: Type.TOptional<Type.TString>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                step: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"number">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TBoolean>;
                display: Type.TOptional<Type.TLiteral<"chip">>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"boolean">;
            }>, Type.TObject<{
                options: Type.TArray<Type.TObject<{
                    value: Type.TString;
                    label: Type.TString;
                }>>;
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"select">;
            }>, Type.TObject<{
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"secret">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"host">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"duration">;
            }>, Type.TObject<{
                item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                maxItems: Type.TOptional<Type.TInteger>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"list">;
            }>, Type.TObject<{
                capability: Type.TString;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"deviceRef">;
            }>, Type.TObject<{
                nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                multiple: Type.TOptional<Type.TBoolean>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"nodeRef">;
            }>]>>;
        }>>;
        storage: Type.TOptional<Type.TObject<{
            groups: Type.TOptional<Type.TArray<Type.TObject<{
                id: Type.TString;
                label: Type.TString;
            }>>>;
            fields: Type.TArray<Type.TUnion<[Type.TObject<{
                default: Type.TOptional<Type.TString>;
                minLength: Type.TOptional<Type.TInteger>;
                maxLength: Type.TOptional<Type.TInteger>;
                pattern: Type.TOptional<Type.TString>;
                generate: Type.TOptional<Type.TObject<{
                    prefix: Type.TOptional<Type.TString>;
                    length: Type.TInteger;
                }>>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"string">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                unit: Type.TOptional<Type.TString>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                step: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"number">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TBoolean>;
                display: Type.TOptional<Type.TLiteral<"chip">>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"boolean">;
            }>, Type.TObject<{
                options: Type.TArray<Type.TObject<{
                    value: Type.TString;
                    label: Type.TString;
                }>>;
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"select">;
            }>, Type.TObject<{
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"secret">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TString>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"host">;
            }>, Type.TObject<{
                default: Type.TOptional<Type.TNumber>;
                min: Type.TOptional<Type.TNumber>;
                max: Type.TOptional<Type.TNumber>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"duration">;
            }>, Type.TObject<{
                item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                maxItems: Type.TOptional<Type.TInteger>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"list">;
            }>, Type.TObject<{
                capability: Type.TString;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"deviceRef">;
            }>, Type.TObject<{
                nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                multiple: Type.TOptional<Type.TBoolean>;
                key: Type.TString;
                label: Type.TString;
                help: Type.TOptional<Type.TString>;
                group: Type.TOptional<Type.TString>;
                advanced: Type.TOptional<Type.TBoolean>;
                required: Type.TOptional<Type.TBoolean>;
                visibleIf: Type.TOptional<Type.TObject<{
                    field: Type.TString;
                    equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                    in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                }>>;
                type: Type.TLiteral<"nodeRef">;
            }>]>>;
        }>>;
    }>;
    priority: Type.TInteger;
    running: Type.TBoolean;
    enabledTargets: Type.TArray<Type.TString>;
}>;
export type StrategyInfo = Static<typeof StrategyInfo>;
export declare const StrategyList: Type.TObject<{
    strategies: Type.TArray<Type.TObject<{
        key: Type.TString;
        addon: Type.TString;
        id: Type.TString;
        name: Type.TString;
        description: Type.TUnion<[Type.TString, Type.TNull]>;
        uses: Type.TArray<Type.TString>;
        targets: Type.TArray<Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>>;
        config: Type.TObject<{
            consumer: Type.TOptional<Type.TObject<{
                groups: Type.TOptional<Type.TArray<Type.TObject<{
                    id: Type.TString;
                    label: Type.TString;
                }>>>;
                fields: Type.TArray<Type.TUnion<[Type.TObject<{
                    default: Type.TOptional<Type.TString>;
                    minLength: Type.TOptional<Type.TInteger>;
                    maxLength: Type.TOptional<Type.TInteger>;
                    pattern: Type.TOptional<Type.TString>;
                    generate: Type.TOptional<Type.TObject<{
                        prefix: Type.TOptional<Type.TString>;
                        length: Type.TInteger;
                    }>>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"string">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TNumber>;
                    unit: Type.TOptional<Type.TString>;
                    min: Type.TOptional<Type.TNumber>;
                    max: Type.TOptional<Type.TNumber>;
                    step: Type.TOptional<Type.TNumber>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"number">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TBoolean>;
                    display: Type.TOptional<Type.TLiteral<"chip">>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"boolean">;
                }>, Type.TObject<{
                    options: Type.TArray<Type.TObject<{
                        value: Type.TString;
                        label: Type.TString;
                    }>>;
                    default: Type.TOptional<Type.TString>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"select">;
                }>, Type.TObject<{
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"secret">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TString>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"host">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TNumber>;
                    min: Type.TOptional<Type.TNumber>;
                    max: Type.TOptional<Type.TNumber>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"duration">;
                }>, Type.TObject<{
                    item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                    default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                    maxItems: Type.TOptional<Type.TInteger>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"list">;
                }>, Type.TObject<{
                    capability: Type.TString;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"deviceRef">;
                }>, Type.TObject<{
                    nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                    multiple: Type.TOptional<Type.TBoolean>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"nodeRef">;
                }>]>>;
            }>>;
            storage: Type.TOptional<Type.TObject<{
                groups: Type.TOptional<Type.TArray<Type.TObject<{
                    id: Type.TString;
                    label: Type.TString;
                }>>>;
                fields: Type.TArray<Type.TUnion<[Type.TObject<{
                    default: Type.TOptional<Type.TString>;
                    minLength: Type.TOptional<Type.TInteger>;
                    maxLength: Type.TOptional<Type.TInteger>;
                    pattern: Type.TOptional<Type.TString>;
                    generate: Type.TOptional<Type.TObject<{
                        prefix: Type.TOptional<Type.TString>;
                        length: Type.TInteger;
                    }>>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"string">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TNumber>;
                    unit: Type.TOptional<Type.TString>;
                    min: Type.TOptional<Type.TNumber>;
                    max: Type.TOptional<Type.TNumber>;
                    step: Type.TOptional<Type.TNumber>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"number">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TBoolean>;
                    display: Type.TOptional<Type.TLiteral<"chip">>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"boolean">;
                }>, Type.TObject<{
                    options: Type.TArray<Type.TObject<{
                        value: Type.TString;
                        label: Type.TString;
                    }>>;
                    default: Type.TOptional<Type.TString>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"select">;
                }>, Type.TObject<{
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"secret">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TString>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"host">;
                }>, Type.TObject<{
                    default: Type.TOptional<Type.TNumber>;
                    min: Type.TOptional<Type.TNumber>;
                    max: Type.TOptional<Type.TNumber>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"duration">;
                }>, Type.TObject<{
                    item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
                    default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
                    maxItems: Type.TOptional<Type.TInteger>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"list">;
                }>, Type.TObject<{
                    capability: Type.TString;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"deviceRef">;
                }>, Type.TObject<{
                    nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
                    multiple: Type.TOptional<Type.TBoolean>;
                    key: Type.TString;
                    label: Type.TString;
                    help: Type.TOptional<Type.TString>;
                    group: Type.TOptional<Type.TString>;
                    advanced: Type.TOptional<Type.TBoolean>;
                    required: Type.TOptional<Type.TBoolean>;
                    visibleIf: Type.TOptional<Type.TObject<{
                        field: Type.TString;
                        equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                        in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
                    }>>;
                    type: Type.TLiteral<"nodeRef">;
                }>]>>;
            }>>;
        }>;
        priority: Type.TInteger;
        running: Type.TBoolean;
        enabledTargets: Type.TArray<Type.TString>;
    }>>;
}>;
export type StrategyList = Static<typeof StrategyList>;
export declare const StrategyOrderBody: Type.TObject<{
    order: Type.TArray<Type.TString>;
}>;
export type StrategyOrderBody = Static<typeof StrategyOrderBody>;
export declare const StrategyParams: Type.TObject<{
    addon: Type.TString;
    id: Type.TString;
    node: Type.TString;
}>;
export type StrategyParams = Static<typeof StrategyParams>;
/** Config einer Strategie für einen Knoten; ohne Eintrag `enabled: false` mit Defaults */
export declare const StrategyTarget: Type.TObject<{
    addon: Type.TString;
    strategy: Type.TString;
    node: Type.TString;
    type: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">]>;
    enabled: Type.TBoolean;
    config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
    schema: Type.TObject<{
        groups: Type.TOptional<Type.TArray<Type.TObject<{
            id: Type.TString;
            label: Type.TString;
        }>>>;
        fields: Type.TArray<Type.TUnion<[Type.TObject<{
            default: Type.TOptional<Type.TString>;
            minLength: Type.TOptional<Type.TInteger>;
            maxLength: Type.TOptional<Type.TInteger>;
            pattern: Type.TOptional<Type.TString>;
            generate: Type.TOptional<Type.TObject<{
                prefix: Type.TOptional<Type.TString>;
                length: Type.TInteger;
            }>>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"string">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            unit: Type.TOptional<Type.TString>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            step: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"number">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TBoolean>;
            display: Type.TOptional<Type.TLiteral<"chip">>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"boolean">;
        }>, Type.TObject<{
            options: Type.TArray<Type.TObject<{
                value: Type.TString;
                label: Type.TString;
            }>>;
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"select">;
        }>, Type.TObject<{
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"secret">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TString>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"host">;
        }>, Type.TObject<{
            default: Type.TOptional<Type.TNumber>;
            min: Type.TOptional<Type.TNumber>;
            max: Type.TOptional<Type.TNumber>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"duration">;
        }>, Type.TObject<{
            item: Type.TUnion<[Type.TLiteral<"string">, Type.TLiteral<"number">, Type.TLiteral<"host">]>;
            default: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>>;
            maxItems: Type.TOptional<Type.TInteger>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"list">;
        }>, Type.TObject<{
            capability: Type.TString;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"deviceRef">;
        }>, Type.TObject<{
            nodeType: Type.TUnion<[Type.TLiteral<"consumer">, Type.TLiteral<"storage">, Type.TLiteral<"producer">, Type.TLiteral<"circuit">]>;
            multiple: Type.TOptional<Type.TBoolean>;
            key: Type.TString;
            label: Type.TString;
            help: Type.TOptional<Type.TString>;
            group: Type.TOptional<Type.TString>;
            advanced: Type.TOptional<Type.TBoolean>;
            required: Type.TOptional<Type.TBoolean>;
            visibleIf: Type.TOptional<Type.TObject<{
                field: Type.TString;
                equals: Type.TOptional<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>;
                in: Type.TOptional<Type.TArray<Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean]>>>;
            }>>;
            type: Type.TLiteral<"nodeRef">;
        }>]>>;
    }>;
    /** Vorgabe der Strategie für den Knoten im letzten Zyklus */
    directive: Type.TUnion<[Type.TObject<{
        target: Type.TString;
        kind: Type.TUnion<[Type.TLiteral<"force-on">, Type.TLiteral<"force-off">, Type.TLiteral<"min-power">, Type.TLiteral<"battery-mode">]>;
        value: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TUnion<[Type.TLiteral<"normal">, Type.TLiteral<"hold">, Type.TLiteral<"charge">]>]>>;
        until: Type.TNumber;
        reason: Type.TObject<{
            key: Type.TString;
            params: Type.TOptional<Type.TRecord<"^.*$", Type.TUnion<[Type.TNumber, Type.TString]>>>;
        }>;
    }>, Type.TNull]>;
}>;
export type StrategyTarget = Static<typeof StrategyTarget>;
export declare const StrategyTargetBody: Type.TObject<{
    enabled: Type.TBoolean;
    config: Type.TRecord<"^.*$", Type.TUnion<[Type.TString, Type.TNumber, Type.TBoolean, Type.TArray<Type.TUnion<[Type.TString, Type.TNumber]>>, Type.TNull]>>;
}>;
export type StrategyTargetBody = Static<typeof StrategyTargetBody>;

// ── schema/system-settings.d.ts ──
import Type, { type Static } from "typebox";
import type { SettingsSchema } from "./settings-schema.js";
/** Standard und Grenzen des Schreibintervalls der Historie [s] */
export declare const HISTORY_FLUSH_DEFAULT = 300;
/** Aufbewahrung der 1-Minuten-Werte [Tage] */
export declare const RETENTION_1M_DEFAULT = 90;
/** Höchstlänge von Hausname und Adresse */
export declare const HOUSE_NAME_MAX = 80;
export declare const ADDRESS_MAX = 200;
/**
 * `timezone` ohne Default im Schema: Es gilt die Zeitzone des Systems. `latitude`/`longitude`
 * sind optional (PV-Prognose ab Phase 12). `houseName` ist öffentlich (Systeminfo), `address`
 * nur für Admins und nur zur Anzeige.
 */
export declare const SYSTEM_SETTINGS_SCHEMA: SettingsSchema;
export declare const SystemSettings: Type.TObject<{
    houseName: Type.TOptional<Type.TString>;
    address: Type.TOptional<Type.TString>;
    timezone: Type.TString;
    latitude: Type.TOptional<Type.TNumber>;
    longitude: Type.TOptional<Type.TNumber>;
    historyFlushInterval: Type.TNumber;
    retention1m: Type.TNumber;
}>;
export type SystemSettings = Static<typeof SystemSettings>;
/** Teilmenge; `null` (bei Texten auch `""`) löscht den Wert */
export declare const SystemSettingsBody: Type.TObject<{
    houseName: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    address: Type.TOptional<Type.TUnion<[Type.TString, Type.TNull]>>;
    timezone: Type.TOptional<Type.TString>;
    latitude: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
    longitude: Type.TOptional<Type.TUnion<[Type.TNumber, Type.TNull]>>;
    historyFlushInterval: Type.TOptional<Type.TNumber>;
    retention1m: Type.TOptional<Type.TNumber>;
}>;
export type SystemSettingsBody = Static<typeof SystemSettingsBody>;
/** Standort für Addons (`core.location`); ohne Angabe `null` */
export declare const Location: Type.TObject<{
    lat: Type.TUnion<[Type.TNumber, Type.TNull]>;
    lon: Type.TUnion<[Type.TNumber, Type.TNull]>;
    timezone: Type.TString;
}>;
export type Location = Static<typeof Location>;

// ── schema/view-icons.d.ts ──
export declare const VIEW_ICON_NAMES: readonly ["home", "bolt", "sun", "battery", "grid", "plug", "car", "chart", "addons", "users", "user", "sliders", "pin", "clock", "layers", "door", "thermo", "washer", "dish", "lamp", "snow", "drop", "flame", "monitor", "radiator", "fan", "gauge", "tag", "cloud", "cloudsun", "shield", "check", "plus", "minus", "search", "chev-r", "chev-l", "chev-d", "chev-u", "arrow-r", "arrow-u", "arrow-d", "lock", "unlock", "eye", "key", "download", "upload", "refresh", "power", "star", "store", "wifi", "more", "x", "info", "alert", "grip", "logout", "globe", "calendar", "list", "tiles", "fuse", "sparkle", "code", "moon", "tablet", "phone", "edit", "trash", "filter", "link", "bell", "leaf", "pause", "sort", "menu", "panel-l", "panel-r", "box", "map", "stairs", "tree"];
export type ViewIconName = (typeof VIEW_ICON_NAMES)[number];

// ── slots.d.ts ──
/** Slot einer Leistungs- oder Preisreihe (gleiche Form wie `ImageSlot`) */
export interface ValueSlot {
    start: number;
    end: number;
    value: number;
}
/** Slot, der den Zeitpunkt `ts` enthält (Beginn eingeschlossen, Ende nicht), sonst `undefined` */
export declare function slotAt<T extends {
    start: number;
    end: number;
}>(slots: readonly T[], ts: number): T | undefined;
/**
 * Energie [Wh] einer Leistungsreihe (`value` in W) im Zeitraum `from`…`to`; Slots, die den Zeitraum
 * nur teilweise abdecken, zählen anteilig (z. B. Rest der PV-Prognose für heute)
 */
export declare function slotEnergy(slots: readonly ValueSlot[], from: number, to: number): number;
/**
 * Summe mehrerer Leistungsreihen (z. B. PV-Prognosen mehrerer Dachflächen). Die Grenzen aller Slots
 * teilen die Zeit; jeder Abschnitt, den mindestens eine Reihe abdeckt, erhält die Summe der Werte.
 */
export declare function sumSlots(series: readonly (readonly ValueSlot[])[]): ValueSlot[];

// ── sun.d.ts ──
export interface SunTimes {
    /** Sonnenaufgang in ms */
    sunrise: number;
    /** Sonnenuntergang in ms */
    sunset: number;
}
/**
 * Sonnenauf- und -untergang am Tag `day` (`YYYY-MM-DD` in `timezone`) bei Breite `lat` und Länge
 * `lon` (Ost positiv). `null` bei Polartag oder Polarnacht.
 */
export declare function sunTimes(day: string, lat: number, lon: number, timezone: string): SunTimes | null;

// ── testing/addon-context.d.ts ──
import type { Clock } from "../clock.js";
import type { Reason } from "../schema/control.js";
import type { VoltgateEvent } from "../schema/events.js";
import type { AddonHistoryQuery, HistorySeries } from "../schema/history.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type { AddonPermissions } from "../schema/manifest.js";
import type { Location } from "../schema/system-settings.js";
import type { AddonContext } from "../worker.js";
import { ImportedHistory } from "./history-import.js";
export interface TestAddonOptions {
    clock?: Clock;
    settings?: SettingValues;
    location?: Location;
    /** Berechtigungen wie im Manifest; ohne `location: "read"` sind Breite und Länge `null` */
    permissions?: AddonPermissions;
    /** Antwort auf `history.query`; ohne leere Reihen */
    history?: (query: AddonHistoryQuery) => HistorySeries;
    /** Übersetzung; ohne `key` bzw. `key {"param":…}` */
    translate?: (lang: string, text: Reason) => string;
}
/** AddonContext mit KV im Speicher, z. B. für Strategien und Routen */
export interface TestAddonContext extends AddonContext {
    kvData: Map<string, unknown>;
    lines: string[];
    /** Über `history.import` übernommene Zeilen */
    imported: ImportedHistory;
    /** Gesendete eigene Ereignisse (ohne Präfix); `assets` nur, wenn angegeben */
    emitted: {
        name: string;
        text: Reason;
        data: Record<string, unknown>;
        assets?: string[];
    }[];
    /** Über `notifications.status` gemeldete Zahlen der Kanäle */
    reportedChannels: number[];
    /** Ereignis an die passenden Listener geben und warten, bis sie fertig sind */
    deliver(event: VoltgateEvent): Promise<void>;
}
export declare const NO_LOCATION: Location;
/** Standort, wie ihn der Core einem Addon gibt: Koordinaten nur mit `permissions.location` */
export declare function locationFor(location: Location | undefined, permissions: AddonPermissions | undefined): Location;
export declare function createTestAddonContext(options?: TestAddonOptions): TestAddonContext;
/** Übersetzung in Tests: Schlüssel, mit Parametern als JSON */
export declare function keyText(_lang: string, text: Reason): string;
/** Leere Reihen für jeden angefragten Schlüssel */
export declare function emptySeries(query: AddonHistoryQuery): HistorySeries;

// ── testing/device-context.d.ts ──
import type { DeviceContext } from "../worker.js";
import { type TestAddonOptions } from "./addon-context.js";
export interface TestDeviceContext extends DeviceContext {
    /** Alle `publish`-Aufrufe in Reihenfolge; `ts` = Zeitpunkt der Messung bzw. die Uhr */
    published: {
        capability: string;
        values: Record<string, unknown>;
        ts: number;
    }[];
    /** Alle `status`-Aufrufe in Reihenfolge */
    statuses: {
        state: "ok" | "error";
        message?: string;
    }[];
    /** Alle `identity`-Aufrufe in Reihenfolge (auch Wiederholungen) */
    identities: string[];
    /** Inhalt des KV-Speichers des Addons */
    kvData: Map<string, unknown>;
    /** Geloggte Zeilen (logfmt) */
    lines: string[];
    /** Zusammengeführte Werte einer Capability über alle Meldungen */
    latest(capability: string): Record<string, unknown>;
}
export interface TestDeviceOptions extends TestAddonOptions {
    id?: string;
    type?: string;
    /** `ctx.provides` der Verbindung; Standard leer */
    provides?: readonly string[];
}
export declare function createTestDeviceContext(options?: TestDeviceOptions): TestDeviceContext;

// ── testing/fake-clock.d.ts ──
import type { Clock, TimerHandle } from "../clock.js";
export declare class FakeClock implements Clock {
    readonly timeScale = 1;
    private current;
    private timers;
    private nextId;
    /** `start`: Startzeit in ms seit Epoche (Standard 2026-01-01T00:00:00Z) */
    constructor(start?: number);
    now(): number;
    setTimeout(fn: () => void, ms: number): TimerHandle;
    setInterval(fn: () => void, ms: number): TimerHandle;
    /** Anzahl offener Timer */
    get pending(): number;
    /** Stellt die Uhr um `ms` vor und ruft alle fälligen Timer synchron auf */
    advance(ms: number): void;
    /** Wie `advance`, wartet aber nach jedem Timer auf offene Promises (für async Abläufe) */
    advanceAsync(ms: number): Promise<void>;
    private schedule;
    private nextDue;
    private fire;
    private remove;
}
/** Lässt laufende Promise-Ketten abarbeiten */
export declare function flushPromises(): Promise<void>;

// ── testing/harness/device.d.ts ──
import type { DeviceState, FakeCore, Publication } from "./fake-core.js";
export interface DeviceCommands {
    command(id: string, capability: string, name: string, args?: Record<string, unknown>): Promise<void>;
    removeDevice(id: string): Promise<void>;
}
export declare class HarnessDevice {
    private readonly core;
    private readonly commands;
    readonly id: string;
    readonly type: string;
    constructor(core: FakeCore, commands: DeviceCommands, id: string, type: string);
    /** Alle Meldungen (`publish`) in Reihenfolge */
    get published(): readonly Publication[];
    /** Alle Zustände (`status`) in Reihenfolge */
    get states(): readonly DeviceState[];
    /** Gemeldete Kennungen (`ctx.identity`) in Reihenfolge; das SDK sendet nur Änderungen */
    get identities(): readonly string[];
    /** Letzter Zustand oder null, wenn das Gerät noch keinen gemeldet hat */
    get status(): DeviceState | null;
    /** Zusammengeführte Werte einer Capability über alle Meldungen */
    values(capability: string): Record<string, unknown>;
    /** Befehl wie über die API, z. B. `command("switch@1", "set", { on: true })` */
    command(capability: string, name: string, args?: Record<string, unknown>): Promise<void>;
    remove(): Promise<void>;
}

// ── testing/harness/fake-core.d.ts ──
import type { Clock } from "../../clock.js";
import { RpcChannel } from "../../internal/rpc-channel.js";
import type { CapabilityDef } from "../../schema/capabilities.js";
import type { Reason } from "../../schema/control.js";
import type { EventEmit } from "../../schema/events.js";
import type { AddonHistoryQuery, HistorySeries } from "../../schema/history.js";
import type { AddonPermissions } from "../../schema/manifest.js";
import { type RouteDecl } from "../../schema/rpc.js";
import type { Location } from "../../schema/system-settings.js";
import { ImportedHistory } from "../history-import.js";
import type { Pipe } from "./pipe.js";
export interface FakeCoreOptions {
    id: string;
    clock: Clock;
    /** Capabilities des Cores und des Addons (für die Prüfung der Datenpunkte) */
    capabilities: readonly CapabilityDef[];
    location?: Location;
    /** Berechtigungen aus dem Manifest (`location`, `history`) */
    permissions?: AddonPermissions;
    /** Antwort auf `history.query`; ohne leere Reihen */
    history?: (query: AddonHistoryQuery) => HistorySeries;
    /** Übersetzung; ohne `key` bzw. `key {"param":…}` */
    translate?: (lang: string, text: Reason) => string;
}
export interface Publication {
    capability: string;
    values: Record<string, unknown>;
    ts: number;
}
export interface DeviceState {
    state: "ok" | "error";
    message: string | null;
}
export declare class FakeCore {
    private readonly opts;
    readonly channel: RpcChannel;
    readonly kv: Map<string, unknown>;
    /** logfmt-Zeilen des Addons, jede mit `addon=<id>` */
    readonly lines: string[];
    /** Verstöße gegen den Vertrag (ungültige Datenpunkte, Parameter, Vorgaben) */
    readonly problems: string[];
    readonly emitted: EventEmit[];
    /** Über `notifications.status` gemeldete Zahlen der Kanäle */
    readonly reportedChannels: number[];
    /** Über `history.import` übernommene Zeilen */
    readonly imported: ImportedHistory;
    readonly publications: Map<string, Publication[]>;
    readonly states: Map<string, DeviceState[]>;
    /** Gemeldete Kennungen (`ctx.identity`) je Gerät */
    readonly identities: Map<string, string[]>;
    /** Gerätetypen der konfigurierten Geräte (für `provides`) */
    readonly devices: Map<string, {
        description?: string | undefined;
        config?: {
            groups?: {
                label: string;
                id: string;
            }[] | undefined;
            fields: ({
                pattern?: string | undefined;
                maxLength?: number | undefined;
                required?: boolean | undefined;
                default?: string | undefined;
                minLength?: number | undefined;
                generate?: {
                    prefix?: string | undefined;
                    length: number;
                } | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                type: "string";
                key: string;
                label: string;
            } | {
                required?: boolean | undefined;
                default?: number | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                unit?: string | undefined;
                min?: number | undefined;
                max?: number | undefined;
                step?: number | undefined;
                type: "number";
                key: string;
                label: string;
            } | {
                required?: boolean | undefined;
                default?: boolean | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                display?: "chip" | undefined;
                type: "boolean";
                key: string;
                label: string;
            } | {
                required?: boolean | undefined;
                default?: string | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                type: "select";
                key: string;
                label: string;
                options: {
                    label: string;
                    value: string;
                }[];
            } | {
                required?: boolean | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                type: "secret";
                key: string;
                label: string;
            } | {
                required?: boolean | undefined;
                default?: string | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                type: "host";
                key: string;
                label: string;
            } | {
                required?: boolean | undefined;
                default?: number | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                min?: number | undefined;
                max?: number | undefined;
                type: "duration";
                key: string;
                label: string;
            } | {
                maxItems?: number | undefined;
                required?: boolean | undefined;
                default?: (string | number)[] | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                type: "list";
                key: string;
                label: string;
                item: "string" | "number" | "host";
            } | {
                required?: boolean | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                type: "deviceRef";
                key: string;
                label: string;
                capability: string;
            } | {
                required?: boolean | undefined;
                help?: string | undefined;
                group?: string | undefined;
                advanced?: boolean | undefined;
                visibleIf?: {
                    equals?: string | number | boolean | undefined;
                    in?: (string | number | boolean)[] | undefined;
                    field: string;
                } | undefined;
                multiple?: boolean | undefined;
                type: "nodeRef";
                key: string;
                label: string;
                nodeType: "consumer" | "storage" | "producer" | "circuit";
            })[];
        } | undefined;
        recommended?: boolean | undefined;
        pollInterval?: number | undefined;
        staleAfter?: number | undefined;
        replaces?: {
            config?: Record<string, string | number | boolean | (string | number)[] | null> | undefined;
            type: string;
            provides: string[];
        }[] | undefined;
        assets?: ("consumer" | "storage" | "producer" | "grid" | "measurement")[] | undefined;
        type: string;
        name: string;
        provides: string[];
    }>;
    patterns: string[];
    routes: RouteDecl[];
    private startup;
    constructor(opts: FakeCoreOptions, pipe: Pipe);
    /** Erfüllt sich mit `ready`, scheitert mit `fatal` */
    get started(): Promise<void>;
    private handle;
    private handlers;
    private importHistory;
    private event;
    private eventHandlers;
    /**
     * Prüft wie der Core: bekanntes Gerät, Capability aus `provides`, gültige Werte; ein Zeitstempel
     * aus der Zukunft gilt als jetzt
     */
    private publish;
}

// ── testing/harness/load.d.ts ──
import { type AddonManifest } from "../../schema/manifest.js";
import type { AddonDefinition } from "../../worker.js";
export declare function readAddonManifest(addonDir: string): Promise<AddonManifest>;
/**
 * Quelle des Workers (`worker.mjs` → `src/worker.ts`), sonst die gebaute Datei. Jeder Harness lädt
 * das Modul neu (Zustand auf Modulebene von `src/worker.ts` wird nicht geteilt).
 */
export declare function loadDefinition(addonDir: string, manifest: AddonManifest, module?: string): Promise<AddonDefinition>;

// ── testing/harness/pipe.d.ts ──
import type { RpcTransport } from "../../internal/rpc-channel.js";
import type { CoreConnection } from "../../worker/transport.js";
export interface Pipe {
    /** Seite des Addons (für `startRuntime`) */
    addon: CoreConnection;
    /** Seite des Cores; `receive` bekommt die Texte des Addons */
    core(receive: (text: string) => void): RpcTransport;
}
/** Zustellung als Microtask: keine Rekursion zwischen Anfrage und Antwort, Reihenfolge bleibt */
export declare function createPipe(): Pipe;

// ── testing/history-import.d.ts ──
import type { HistoryImport, HistoryImportResult } from "../schema/history.js";
export declare class ImportedHistory {
    /** Schlüssel `<key>@<ts>` */
    readonly quarters: Map<string, {
        key: string;
        ts: number;
        energy: number;
    }>;
    /** Schlüssel `<key>@<day>` */
    readonly days: Map<string, {
        cost?: number | null | undefined;
        key: string;
        day: string;
        importWh: number;
        exportWh: number;
    }>;
    readonly sessions: Map<string, {
        consumer: string;
        id: string;
        energy: number;
        cost: number | null;
        start: number;
        end: number;
        solar: number;
    }>;
    /** Anzahl der Aufrufe (Blöcke) */
    blocks: number;
    add(batch: HistoryImport): HistoryImportResult;
}

// ── testing/index.d.ts ──
export { FakeClock, flushPromises } from "./fake-clock.js";
export { createTestLogger, type TestLogger } from "./logfmt.js";
export { createTestAddonContext, type TestAddonContext, type TestAddonOptions, } from "./addon-context.js";
export { createTestDeviceContext, type TestDeviceContext, type TestDeviceOptions, } from "./device-context.js";
export { testStrategyImage, type TestImageInput, type TestNodeInput } from "./strategy-image.js";
export { createWorkerHarness, HarnessDevice, WorkerHarness, type DeviceState, type HarnessDeviceOptions, type HarnessResponse, type HarnessStrategy, type HarnessTarget, type Publication, type WorkerHarnessOptions, } from "./worker-harness.js";
export { createViewContext, loadViewMessages, renderView, viewApiError, type ApiResponder, type FakeViewContext, type RenderedView, type RenderOptions, type ViewContextOptions, } from "./view-harness.js";
export { waitFor, type WaitOptions } from "./wait.js";
export { ImportedHistory } from "./history-import.js";

// ── testing/logfmt.d.ts ──
import type { LogFields, Logger } from "../logger.js";
export interface TestLogger {
    logger: Logger;
    /** Alle Zeilen in Reihenfolge, ohne Zeitstempel */
    lines: string[];
}
/** Logger, der jede Zeile in `lines` sammelt; `base` steht vor den Feldern jeder Zeile */
export declare function createTestLogger(base?: LogFields): TestLogger;

// ── testing/playwright-api.d.ts ──
import type { Page } from "@playwright/test";
import type { Asset, AssetFunction } from "../schema/asset.js";
import type { UserRole } from "../schema/api/auth.js";
import type { CircuitBody, FeedInRate, FloorsBody, GridLimits, HouseInfo, RoomBody } from "../schema/house.js";
export interface NewDevice {
    /** Standard `simulator` */
    addon?: string;
    type: string;
    name: string;
    config?: Record<string, unknown>;
}
/** Gerät an einer vorhandenen Verbindung (Kennung) oder an einer neuen */
export interface NewAsset {
    device: string | NewDevice;
    function: AssetFunction;
    /** Kennung des Geräts aus dem Namen (`Wallbox` → `wallbox`) */
    name: string;
    room?: string | null;
    circuit?: string | null;
    /** „Schalten erlauben“, Standard aus */
    switchable?: boolean;
    settings?: Record<string, unknown>;
}
/** Teile des Hauses; Räume und Stromkreise werden in dieser Reihenfolge angelegt */
export interface NewHouse {
    grid?: GridLimits;
    /** Vergütung für Einspeisung; der erste Satz mit `from: null` */
    feedIn?: FeedInRate[];
    floors?: FloorsBody;
    rooms?: RoomBody[];
    /** `parent` und `meter` verweisen auf vorher angelegte Kreise bzw. Geräte */
    circuits?: CircuitBody[];
}
/** Benutzer für `createUser`; Standard Rolle `user` */
export interface NewUser {
    name: string;
    login: string;
    role?: UserRole;
}
export interface VoltgateApi {
    get<T>(path: string): Promise<T>;
    post<T = unknown>(path: string, data: object): Promise<T>;
    put<T = unknown>(path: string, data: object): Promise<T>;
    /** Legt eine Verbindung an und liefert ihre Id */
    createDevice(device: NewDevice): Promise<string>;
    /** Legt ein Gerät an (mit neuer Verbindung, wenn `device` ein Objekt ist) */
    createAsset(asset: NewAsset): Promise<Asset>;
    /** Setzt Netzgrenzen, Vergütung und Etagen, legt Räume und Stromkreise an */
    setHouse(house: NewHouse): Promise<HouseInfo>;
    /**
     * Legt einen Benutzer an (nur Admin); liefert ID und Startpasswort. Nach der Anmeldung damit ist die
     * Sitzung nur lesend, bis `PUT /api/v1/auth/password` ein eigenes Passwort setzt.
     */
    createUser(user: NewUser): Promise<{
        id: number;
        password: string;
    }>;
    /** Ersetzt die Freigaben eines Users durch die Geräte `assets` (nur Admin) */
    setGrants(id: number, assets: string[]): Promise<void>;
}
/** API des Cores unter `url` im Namen der angemeldeten Seite */
export declare function voltgateApi(page: Page, url: string): VoltgateApi;

// ── testing/playwright.d.ts ──
import type { Page } from "@playwright/test";
import { type VoltgateApi } from "./playwright-api.js";
export { voltgateApi, type NewAsset, type NewDevice, type NewHouse, type NewUser, type VoltgateApi, } from "./playwright-api.js";
/** Einstellungen des Cores nur für Tests (in Produktion wirkungslos) */
export interface VoltgateTestSettings {
    /** Zeitraffer, z. B. 60: 1 s echte Zeit = 1 min Core-Zeit */
    timeScale?: number;
    /** Startzeit der Uhr (ISO 8601) */
    startTime?: string;
    /** mDNS-Treffer aus einer JSON-Datei `{ services: [{ name, type, host, addresses, port, txt }] }` */
    mdnsFile?: string;
    /**
     * Ohne Internet (Standard true): Katalog und Releases auf einer geschlossenen lokalen Adresse,
     * Adresssuche und Karte aus. `false` nutzt die echten Dienste wie `voltgate-addon dev`.
     */
    offline?: boolean;
}
export interface VoltgateWithAddonOptions extends VoltgateTestSettings {
    /** Ordner mit voltgate-addon.json (wird gebaut und als `local` installiert) */
    addonDir: string;
    /** Weitere Addon-Ordner, vorher gebaut, installiert und aktiviert */
    addonDirs?: string[];
    /** Simulator mit Standardanlage, Standard true */
    simulator?: boolean;
    /** Standard: freier Port */
    port?: number;
    password?: string;
    /** Zeilen des Core-Logs (logfmt), z. B. zum Anhängen an den Testbericht */
    onLine?: (line: string) => void;
}
export interface StartedVoltgate {
    url: string;
    /** Anmeldename des Admins (`admin`) */
    loginName: string;
    password: string;
    /** Installierte Version des Addons, z. B. `1.0.0-dev.1` */
    version: string;
    /** Meldet die Seite als Admin an (Cookie im Kontext der Seite) und öffnet `hash`, z. B. `#/addons` */
    login(page: Page, hash?: string): Promise<void>;
    /** REST-API im Namen der (angemeldeten) Seite */
    api(page: Page): VoltgateApi;
    stop(): Promise<void>;
}
export declare function startVoltgateWithAddon(options: VoltgateWithAddonOptions): Promise<StartedVoltgate>;
/** Anmeldung über die API mit dem Cookie-Speicher der Seite, dann die Seite öffnen */
export declare function loginPage(page: Page, url: string, login: string, password: string, hash?: string): Promise<void>;

// ── testing/strategy-image.d.ts ──
import type { NodeType } from "../schema/site.js";
import type { ImageConsumer, ImageSlot, StrategyImage } from "../schema/strategy.js";
export interface TestNodeInput {
    id: string;
    type?: NodeType;
    parent?: string | null;
    /** z. B. `{ "battery@1/soc": 55 }`; ein `ImageReading` setzt Qualität und Zeit selbst */
    readings?: Record<string, unknown>;
    /** Nur Speicher: Einstellungen wie `ImageNode.settings`, z. B. `{ holdWhile: ["wallbox"] }` */
    settings?: Record<string, unknown>;
}
export interface TestImageInput {
    ts?: number;
    timezone?: string;
    dryRun?: boolean;
    nodes?: TestNodeInput[];
    consumers?: (Partial<ImageConsumer> & {
        id: string;
    })[];
    /** Preise in ct/kWh */
    tariff?: ImageSlot[] | null;
    forecast?: ImageSlot[] | null;
}
export declare function testStrategyImage(input?: TestImageInput): StrategyImage;

// ── testing/view-harness.d.ts ──
import { type Messages } from "../internal/i18n.js";
import { type SwitchAsset } from "../access.js";
import type { SessionInfo } from "../schema/api/system.js";
import type { WsTopic } from "../schema/api/ws.js";
import type { SettingValue } from "../schema/settings-schema.js";
import type { Theme, ViewApiError, ViewApiInit, ViewContext } from "../view.js";
import { type WaitOptions } from "./wait.js";
/** Antwort auf `ctx.api`; ein geworfener Fehler (z. B. `viewApiError`) lehnt die Anfrage ab */
export type ApiResponder = (path: string, init?: ViewApiInit) => unknown;
export interface ViewContextOptions {
    /** id des Addons, Standard `test-addon` */
    addon?: string;
    settings?: Record<string, SettingValue>;
    /** Funktion oder Tabelle `"<pfad>"` bzw. `"<METHODE> <pfad>"` → Antwort; sonst 404 */
    api?: ApiResponder | Record<string, unknown>;
    locale?: string;
    theme?: Theme;
    /** Zeitzone der Anlage; Standard `Europe/Berlin` */
    timezone?: string;
    /** Name des Hauses; Standard `null` */
    houseName?: string | null;
    /** Flache Texte (`<addon>.key` → Text); ohne: Schlüssel mit Parametern als JSON */
    messages?: Messages;
    /** Snapshot je WS-Thema, den ein neues Abo sofort bekommt */
    live?: Partial<Record<WsTopic, unknown>>;
    /** Sitzung; Standard Admin (`scope: "admin"`, `switchable: "all"`) */
    session?: Partial<SessionInfo>;
    /** Geräte für `canSwitch`/`canSetTarget`; unbekannte sind nicht schaltbar */
    assets?: SwitchAsset[];
}
export interface FakeViewContext extends ViewContext {
    /** Aufrufe von `ctx.api` in Reihenfolge */
    readonly calls: {
        path: string;
        init?: ViewApiInit;
    }[];
    /** Ziele von `ctx.navigate` */
    readonly navigated: string[];
    /** Ereignis an alle Abos eines Themas (wie ein WS-Ereignis) */
    publish(topic: WsTopic, payload: unknown): void;
    /** Sprache oder Darstellung ändern; ruft die Listener von `onEnvChange` */
    setEnv(env: {
        locale?: string;
        theme?: Theme;
    }): void;
}
/** Fehler wie aus `ctx.api` (HTTP-Status und Code) */
export declare function viewApiError(status: number, code: string, message?: string): ViewApiError;
export declare function createViewContext(options?: ViewContextOptions): FakeViewContext;
/** Texte eines Addons aus `<addonDir>/i18n/<locale>.json` für `messages` (Namensraum = id) */
export declare function loadViewMessages(addonDir: string, addonId: string, locale?: string): Messages;
export interface RenderedView<E extends HTMLElement> {
    el: E;
    ctx: FakeViewContext;
    /** Shadow Root des Elements (bzw. das Element ohne Shadow DOM) */
    root: ParentNode;
    query<T extends Element = Element>(selector: string): T | null;
    /** Text von `[data-testid=<id>]` ohne Leerraum am Rand; `undefined`, wenn es fehlt */
    text(testId: string): string | undefined;
    /** Wartet, bis `check` einen Wert liefert (z. B. ein Element nach einer Anfrage) */
    waitFor<T>(check: () => T | null | undefined | false, options?: WaitOptions): Promise<T>;
    /** Wartet auf das nächste Rendern */
    update(): Promise<void>;
    remove(): void;
}
export interface RenderOptions extends ViewContextOptions {
    /** Eigener Kontext statt eines neuen aus den Optionen */
    ctx?: FakeViewContext;
}
/** Erzeugt `<tag>`, setzt `ctx` und die Slot-Properties, hängt es ein und wartet aufs Rendern */
export declare function renderView<E extends HTMLElement = HTMLElement>(tag: string, props?: Record<string, unknown>, options?: RenderOptions): Promise<RenderedView<E>>;

// ── testing/wait.d.ts ──
export interface WaitOptions {
    /** Höchstens so lange warten (echte Zeit), Standard 2000 ms */
    timeoutMs?: number;
    /** Abstand der Prüfungen, Standard 10 ms */
    intervalMs?: number;
}
/**
 * Ruft `check` wiederholt auf, bis es einen Wert liefert (nicht `undefined`, `null` oder `false`)
 * und nicht wirft. Nach `timeoutMs` wirft es mit dem letzten Fehler bzw. Wert.
 */
export declare function waitFor<T>(check: () => T | null | undefined | false | Promise<T | null | undefined | false>, { timeoutMs, intervalMs }?: WaitOptions): Promise<T>;

// ── testing/worker-harness.d.ts ──
import { Directive } from "../schema/control.js";
import type { DiscoveredDevice, MdnsService } from "../schema/discovery.js";
import type { VoltgateEvent } from "../schema/events.js";
import type { AddonManifest } from "../schema/manifest.js";
import type { RouteMethod } from "../schema/rpc.js";
import type { StrategyOutlook } from "../schema/outlook.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type { StrategyImage, StrategyTargetInput } from "../schema/strategy.js";
import type { TestResult, UploadedFile } from "../worker.js";
import type { TestAddonOptions } from "./addon-context.js";
import { FakeClock } from "./fake-clock.js";
import { HarnessDevice } from "./harness/device.js";
import { FakeCore } from "./harness/fake-core.js";
import type { ImportedHistory } from "./history-import.js";
export { HarnessDevice } from "./harness/device.js";
export type { DeviceState, Publication } from "./harness/fake-core.js";
/** Berechtigungen kommen aus dem Manifest, nicht aus den Optionen */
export interface WorkerHarnessOptions extends Omit<TestAddonOptions, "clock" | "permissions"> {
    clock?: FakeClock;
    /** Worker-Modul statt `src/<worker>.ts` (bzw. der gebauten Datei) */
    module?: string;
    /** Datenordner des Addons; Standard: neuer temporärer Ordner */
    dataDir?: string;
    logLevel?: "info" | "debug";
}
/** Ziel einer Strategie; ohne `type` die erste Art aus dem Manifest, Config mit Defaults */
export interface HarnessTarget {
    node: string;
    type?: StrategyTargetInput["type"];
    config?: SettingValues;
}
export interface HarnessStrategy {
    evaluate(image: StrategyImage, targets?: HarnessTarget[], now?: number): Promise<Directive[]>;
    /**
     * `strategy.outlook` für ein Ziel; Abweichungen vom Schema landen in `problems`. Ohne `outlook`
     * lehnt die Runtime mit `unknown-method` ab (wie für den Core)
     */
    outlook(image: StrategyImage, target: HarnessTarget, now?: number): Promise<StrategyOutlook>;
}
export interface HarnessResponse {
    status: number;
    body: unknown;
}
/** Optionen eines Geräts im Harness */
export interface HarnessDeviceOptions {
    /** Erkannte Capabilities der Verbindung (`ctx.provides`); Standard: die des Typs */
    provides?: readonly string[];
}
/** Startet das Addon (`start`) und wartet auf `ready`; `fatal` lehnt mit der Meldung ab */
export declare function createWorkerHarness(addonDir: string, options?: WorkerHarnessOptions): Promise<WorkerHarness>;
export declare class WorkerHarness {
    readonly manifest: AddonManifest;
    readonly dataDir: string;
    readonly clock: FakeClock;
    readonly pipe: import("./harness/pipe.js").Pipe;
    private readonly core;
    private settingsValues;
    constructor(manifest: AddonManifest, dataDir: string, options: WorkerHarnessOptions);
    /** Inhalt des KV-Speichers (JSON-Kopien) */
    get kv(): Map<string, unknown>;
    /** logfmt-Zeilen des Addons */
    get logs(): readonly string[];
    /** Verstöße gegen den Vertrag; leer, wenn sich das Addon wie vom Core erwartet verhält */
    get problems(): readonly string[];
    /** Über `ctx.history.import` übernommene Zeilen (nur mit `permissions.history: "write"`) */
    get imported(): ImportedHistory;
    /** Eigene Ereignisse (`ctx.events.emit`), ohne Präfix */
    get emitted(): FakeCore["emitted"];
    /** Über `ctx.notifications.status` gemeldete Zahlen der Kanäle */
    get reportedChannels(): readonly number[];
    get settings(): SettingValues;
    /** @internal Sendet `init` und wartet auf `ready` */
    init(options: WorkerHarnessOptions): Promise<void>;
    /**
     * Legt ein Gerät an und startet es wie der Core (Config geprüft, mit Defaults); `provides` muss
     * wie beim Anlegen im Core eine nicht leere Teilmenge der `provides` des Typs sein
     */
    device(type: string, config?: SettingValues, id?: string, options?: HarnessDeviceOptions): Promise<HarnessDevice>;
    /** Befehl an ein Gerät; Capability, Befehl und Argumente prüft der Harness wie der Core */
    command(id: string, capability: string, name: string, args?: Record<string, unknown>): Promise<void>;
    removeDevice(id: string): Promise<void>;
    /**
     * „Verbindung testen“ ohne Gerät anzulegen; ein Ergebnis, das der Core verwerfen würde (Schema,
     * `provides` außerhalb des Typs oder leer), steht in `problems`
     */
    test(type: string, config?: SettingValues): Promise<TestResult>;
    strategy(id: string): HarnessStrategy;
    /** Anfrage an eine Route wie über `/api/v1/addons/<id>/routes<path>` (ohne Scope-Prüfung) */
    request(method: RouteMethod, path: string, body?: unknown): Promise<HarnessResponse>;
    /** Speichert Settings (geprüft, mit Defaults) und meldet `settings.changed` */
    setSettings(values: SettingValues): Promise<void>;
    /** Stellt ein Ereignis zu, wenn das Addon es abonniert hat; liefert, ob es zugestellt wurde */
    deliver(event: VoltgateEvent): Promise<boolean>;
    /**
     * Wie `POST /api/v1/addons/<id>/uploads`: kopiert die Datei nach `<dataDir>/uploads/<name>` und
     * meldet `upload.received`; braucht `permissions.upload` im Manifest
     */
    upload(file: string, name?: string): Promise<UploadedFile>;
    identify(service: MdnsService): Promise<DiscoveredDevice | null>;
    scan(): Promise<DiscoveredDevice[]>;
    /** Stoppt Geräte und Addon (`stop`) und schließt die Verbindung */
    stop(): Promise<void>;
    private evaluate;
    private outlook;
    private deviceType;
    private assertCommand;
}

// ── time.d.ts ──
/** Zeitzone des Systems */
export declare function systemTimezone(): string;
export declare function isValidTimezone(timezone: string): boolean;
/** Tag `YYYY-MM-DD` des Zeitpunkts in der Zeitzone */
export declare function dayOf(ts: number, timezone: string): string;
/** Stunde `HH` des Zeitpunkts in der Zeitzone */
export declare function hourOf(ts: number, timezone: string): string;
/** `YYYY-MM-DD HH:MM:SS` in der Zeitzone (CSV) */
export declare function localDateTime(ts: number, timezone: string): string;
/** Beginn des Tages (00:00 Ortszeit) in ms */
export declare function startOfDay(day: string, timezone: string): number;
/**
 * Zeitpunkt der Ortszeit `minutes` (seit 00:00) am Tag `day` in ms. Fällt die Uhrzeit in die
 * Lücke der Umstellung auf Sommerzeit, gilt die Zeit danach (02:30 → 03:30).
 */
export declare function atLocalTime(day: string, minutes: number, timezone: string): number;
/** Minuten seit 00:00 aus `HH:MM`, sonst `null` */
export declare function parseTimeOfDay(text: string): number | null;
/** `HH:MM` des Zeitpunkts in der Zeitzone */
export declare function timeOfDay(ts: number, timezone: string): string;
/** Tag `n` Tage nach `day` (Kalender, ohne Zeitzone) */
export declare function addDays(day: string, n: number): string;
/** Ende des Tages von `ts` (Beginn des Folgetags) in ms */
export declare function endOfDay(ts: number, timezone: string): number;
/** Wochentag 0 = Montag … 6 = Sonntag */
export declare function weekday(day: string): number;

// ── view.d.ts ──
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
export { canSetNotification, canSetTarget, canSwitch, grantable, type SwitchAsset, type SwitchSession, } from "./access.js";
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
export declare function apiErrorText(t: ViewContext["t"], err: unknown): string;
/** Was die Shell einer View gibt; gleich für alle Slots */
export interface ViewContext {
    /** Das eigene Addon mit seinen Settings (ohne Secrets) */
    readonly addon: {
        id: string;
        settings: Record<string, SettingValue>;
    };
    /** WS-Thema abonnieren; zuerst kommt der Snapshot. Liefert die Abmeldung */
    subscribe(topic: WsTopic, filter: WsFilter | undefined, callback: (payload: unknown) => void): () => void;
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
    page: {
        ctx: ViewContext;
    };
    /**
     * `arranging`: Die Übersicht wird gerade angeordnet, die Karte darf ihre Einstellungen anbieten.
     * `options`: gespeicherte Einstellungen der Karte für den Benutzer (`{}` = Standard)
     */
    "dashboard.card": {
        ctx: ViewContext;
        arranging: boolean;
        options: CardOptions;
    };
    "consumer.actions": {
        ctx: ViewContext;
        consumer: ConsumerStatus;
    };
    "storage.actions": {
        ctx: ViewContext;
        storage: SiteNode;
    };
    "device.detail": {
        ctx: ViewContext;
        device: DeviceInfo;
    };
    "settings.section": {
        ctx: ViewContext;
    };
}
export type ViewProps<S extends ViewSlot> = SlotProps[S];
export type { CardOptions };
/**
 * Ereignis einer Karte im Slot `dashboard.card` mit ihren neuen Einstellungen (`bubbles` und
 * `composed`); die Übersicht speichert sie je Benutzer und setzt danach `options`
 */
export declare const CARD_OPTIONS_EVENT = "voltgate-card-options";
export interface CardOptionsDetail {
    options: CardOptions;
}
/** Dasselbe Ereignis am Slot-Host `<voltgate-slot>`, ergänzt um die Karte (`<addon-id>/<element>`) */
export interface CardOptionsChange extends CardOptionsDetail {
    key: string;
}
/** Strukturell gleich mit Lits `ReactiveControllerHost` (ohne Abhängigkeit von Lit) */
export interface ControllerHost {
    addController(controller: {
        hostConnected?(): void;
        hostDisconnected?(): void;
    }): void;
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
export declare class LiveController<T = unknown> {
    private readonly host;
    private readonly options;
    value: T | undefined;
    private unsubscribe;
    constructor(host: ControllerHost, options: LiveOptions<T>);
    hostConnected(): void;
    hostDisconnected(): void;
}

// ── vitest.d.ts ──
import { type ViteUserConfig } from "vitest/config";
/** Konfiguration mit Tests in `test/**\/*.test.ts`; `overrides` ergänzt bzw. ersetzt Felder */
export declare function defineAddonTestConfig(overrides?: ViteUserConfig): ViteUserConfig;

// ── worker/change-log.d.ts ──
import type { LogFields, Logger } from "../logger.js";
export interface ChangeOptions {
    /** Schlüssel des Zustands; ohne gilt `msg` (zwei Zustände mit gleicher Meldung brauchen einen) */
    key?: string;
    /**
     * Verglichener Zustand; ohne werden alle Felder verglichen. Damit steht ein Messwert in der Zeile,
     * ohne dass jede Änderung des Werts eine neue Zeile schreibt (z. B. `{ state: suppressed }`).
     */
    state?: unknown;
}
/** Felder der Zeile; als Funktion erst berechnet, wenn sie gebraucht werden (z. B. lange Reihen) */
export type ChangeFields = LogFields | (() => LogFields);
type ChangeMethod = (msg: string, fields?: ChangeFields, options?: ChangeOptions) => boolean;
/** Liefert `true`, wenn die Zeile geschrieben wurde */
export interface ChangeLog {
    debug: ChangeMethod;
    info: ChangeMethod;
    warn: ChangeMethod;
}
/**
 * Logger, der eine Zeile nur schreibt, wenn sich die Felder (bzw. `options.state`) gegenüber der
 * letzten Zeile desselben Schlüssels geändert haben. Solange `debug` am Logger aus ist, merkt sich
 * `debug` nichts: Nach dem Umschalten auf Debug erscheint der aktuelle Zustand beim nächsten Aufruf.
 * Felder als Funktion zusammen mit `state` kosten nur etwas, wenn die Zeile geschrieben wird.
 * Für Fehler, die beginnen und enden, gibt es `failureLog`.
 */
export declare function changeLog(logger: Logger): ChangeLog;
export {};

// ── worker/clock.d.ts ──
import type { Clock, TimerHandle } from "../clock.js";
/** Uhr der Laufzeit: folgt der Core-Uhr über `sync` */
export interface RuntimeClock extends Clock {
    sync(now: number, timeScale: number): void;
}
export declare class WorkerClock implements RuntimeClock {
    private coreBase;
    private monoBase;
    private scale;
    get timeScale(): number;
    /** Übernimmt Zeit und Zeitraffer des Cores */
    sync(now: number, timeScale: number): void;
    now(): number;
    setTimeout(fn: () => void, ms: number): TimerHandle;
    setInterval(fn: () => void, ms: number): TimerHandle;
}

// ── worker/context.d.ts ──
import type { Clock } from "../clock.js";
import type { RpcChannel } from "../internal/rpc-channel.js";
import type { LogFields, Logger } from "../logger.js";
import type { AddonInit } from "../schema/rpc.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type { AddonContext, UploadedFile } from "../worker.js";
import { EventHub } from "./events.js";
import { type LogLevelState } from "./log-state.js";
export type { LogLevelState } from "./log-state.js";
type Listener<T> = (value: T) => void;
/** Menge von Listenern; ein fehlerhafter Listener betrifft die anderen nicht */
export declare class Listeners<T> {
    private readonly onError;
    private readonly listeners;
    constructor(onError: (err: unknown) => void);
    add(listener: Listener<T>): () => void;
    emit(value: T): void;
}
export interface ContextParts {
    ctx: AddonContext;
    setSettings(values: SettingValues): void;
    /** Level des Cores zur Laufzeit (RPC-Ereignis `log.level`) */
    setLogLevel(level: AddonInit["logLevel"]): void;
    uploads: Listeners<UploadedFile>;
    events: EventHub;
}
export declare function createAddonContext(init: AddonInit, channel: RpcChannel, clock: Clock): ContextParts;
/**
 * Logger, der Zeilen als Ereignis `log` an den Core schickt (dort mit `addon=<id>`); `debug` wird
 * schon hier verworfen, solange der Level des Cores `info` ist
 */
export declare function createRpcLogger(channel: RpcChannel, state: LogLevelState, base?: LogFields): Logger;

// ── worker/devices.d.ts ──
import type { RpcChannel } from "../internal/rpc-channel.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type { AddonContext, DeviceType, TestResult } from "../worker.js";
export interface ConfigureRequest {
    id: string;
    type: string;
    config: SettingValues;
    /** Wirksame Capabilities der Verbindung */
    provides: readonly string[];
}
export interface CommandRequest {
    id: string;
    capability: string;
    name: string;
    args: Record<string, unknown>;
}
export declare class DeviceHost {
    private readonly types;
    private readonly channel;
    private readonly addon;
    private readonly running;
    constructor(types: Record<string, DeviceType<never>>, channel: RpcChannel, addon: AddonContext);
    /** Ersetzt eine laufende Instanz (neue Config) und startet sie */
    configure({ id, type, config, provides }: ConfigureRequest): Promise<void>;
    remove(id: string): Promise<void>;
    command({ id, capability, name, args }: CommandRequest): Promise<void>;
    /** Testet mit einer eigenen Instanz, die nicht gestartet wird und nichts meldet */
    test(type: string, config: SettingValues, provides: readonly string[]): Promise<TestResult>;
    /** Stoppt alle Geräte; ein Fehler betrifft nur das jeweilige Gerät */
    stopAll(): Promise<void>;
    private typeOf;
    private contextOf;
    /** Meldungen an den Core; die Kennung nur bei einer Änderung */
    private emitters;
}

// ── worker/events.d.ts ──
import type { RpcChannel } from "../internal/rpc-channel.js";
import type { VoltgateEvent } from "../schema/events.js";
import type { AddonEvents, Logger } from "../worker.js";
export declare class EventHub {
    private readonly channel;
    private readonly logger;
    readonly api: AddonEvents;
    private readonly listeners;
    constructor(channel: RpcChannel, logger: Logger);
    /** Ereignis vom Core an alle passenden Listener; Fehler eines Listeners werden geloggt */
    dispatch(event: VoltgateEvent): void;
    private on;
    private emit;
    /** Fehlergrenze: Abonnement im Core ersetzen */
    private sync;
    private report;
}

// ── worker/failure-log.d.ts ──
import type { LogFields, Logger } from "../logger.js";
export interface FailureLog {
    /**
     * Meldet einen Fehlschlag: beim Beginn `warn` mit `error = detail`, danach nur bei anderem
     * `detail` `debug` mit `repeated` (Zahl der Fehlschläge bisher), bei gleichem nichts. Liefert
     * `true` beim Beginn.
     */
    failed(detail: string, fields?: LogFields): boolean;
    /** Meldet Erfolg: nur nach einem Fehler `info` mit `failures`; liefert dann `true` */
    recovered(fields?: LogFields): boolean;
    /** Läuft gerade ein Fehlerzustand? */
    readonly failing: boolean;
}
/** Fehlerzustand mit den Meldungen `failedMsg` (Beginn, Folgefehler) und `recoveredMsg` (Ende) */
export declare function failureLog(logger: Logger, failedMsg: string, recoveredMsg: string): FailureLog;

// ── worker/image.d.ts ──
import type { ImageConsumer, ImageNode, ImageReading, StrategyImage } from "../schema/strategy.js";
export declare function nodeOf(image: StrategyImage, id: string): ImageNode | undefined;
export declare function consumerOf(image: StrategyImage, id: string): ImageConsumer | undefined;
/** Wert `<capability>/<key>` eines Knotens, z. B. `readingOf(image, "speicher", "battery@1", "soc")` */
export declare function readingOf(image: StrategyImage, node: string, capability: string, key: string): ImageReading | undefined;
/** Zahl eines Knotens mit Qualität `good`, sonst `null` */
export declare function valueOf(image: StrategyImage, node: string, capability: string, key: string): number | null;
/**
 * Mindestleistung einer Wallbox [W], mit der die Regelung rechnet (`ImageConsumer.charger`, inklusive
 * `minPower` des Verbrauchers). Ältere Cores ohne das Feld: `minCurrent` × 230 V × Phasen (ohne
 * `charger.phases@1` 3) aus Werten mit Qualität `good`. `null`, wenn die Wallbox nicht erreichbar ist.
 */
export declare function chargerMinPower(image: StrategyImage, node: string): number | null;
/**
 * Höchstleistung einer Wallbox [W], mit der die Regelung rechnet (`ImageConsumer.charger`, begrenzt
 * durch `maxPower` des Verbrauchers). Ältere Cores ohne das Feld: `maxCurrent` × 230 V × Phasen (ohne
 * `charger.phases@1` 3) aus Werten mit Qualität `good`. `null`, wenn die Wallbox nicht erreichbar ist.
 */
export declare function chargerMaxPower(image: StrategyImage, node: string): number | null;
/** Eigenschaften eines Speichers mit den Fallbacks, wie Strategien sie brauchen */
export interface StorageParams {
    /** „Halten, solange läuft“: IDs der Verbraucher */
    holdWhile: string[];
    /** Nutzbare Kapazität [Wh]: Feld am Speicher, sonst `battery@1/capacity`; ohne beides `null` */
    capacityWh: number | null;
    /** Reserve [%]: Feld am Speicher, sonst `battery@1/reserveSoc`, sonst 10 */
    reserveSoc: number;
    /** Ladeleistung aus dem Netz [W]: Feld am Speicher, sonst 3000 */
    chargePower: number;
    /** Vorrang bis Ladestand [%]: Feld am Speicher, sonst 50 */
    priorityUntilSoc: number;
}
/**
 * Einstellungen eines Speichers aus `ImageNode.settings` mit den Fallbacks auf die Werte des Geräts
 * (Qualität `good`) und die Defaults. Ältere Cores ohne `settings`: nur Gerät und Defaults.
 */
export declare function storageOf(image: StrategyImage, node: string): StorageParams;

// ── worker/load-profile.d.ts ──
import type { HistorySeries } from "../schema/history.js";
import type { AddonContext } from "../worker.js";
/** Höchstens 30 Tage: 31 Tage über den Herbst-Zeitwechsel lehnt der Core ab (> 31 × 24 h) */
export declare const LOAD_PROFILE_MAX_DAYS = 30;
export interface LoadProfileOptions {
    /** Tage vor heute (1–30); heute zählt nicht mit */
    days: number;
    /** Halbwertszeit des Gewichts in Tagen (Alter ab Beginn des heutigen Tages); ohne gleich gewichtet */
    halfLifeDays?: number;
    /** Werktag (Mo–Fr) und Wochenende (Sa–So) getrennt; Standard `false` */
    splitWeekend?: boolean;
    /**
     * Summierte Reihen (Standard `["home.power"]`). Eine Viertelstunde zählt nur mit Wert der ersten
     * Reihe; fehlende Werte der übrigen zählen 0.
     */
    keys?: readonly string[];
}
/** Ausgewertetes Profil */
export interface LoadProfileTable {
    /** Erwartete Leistung [W] in der Viertelstunde von `ts`; ohne Werte 0 */
    powerAt(ts: number): number;
    /** Tage mit mindestens 48 Viertelstunden mit Wert */
    readonly daysWithData: number;
}
/** Profil aus Reihen der Historie (rein); `now` legt den heutigen Tag für die Gewichte fest */
export declare function buildLoadProfile(series: HistorySeries, timezone: string, now: number, options: LoadProfileOptions): LoadProfileTable;
/**
 * Lädt und hält ein Profil. Neu geladen wird bei einem neuen Tag oder anderen Optionen bzw.
 * Zeitzone; nach einem Fehler (Log `warn`, der alte Stand bleibt) erst nach einer Stunde. Es läuft
 * höchstens eine Abfrage zur Zeit; `refresh` und `request` teilen sie.
 */
export declare class LoadProfile {
    private table;
    private loaded;
    private pending;
    private failure;
    /** Eine Abfrage läuft */
    get loading(): boolean;
    /** Die letzte Abfrage ist fehlgeschlagen */
    get failed(): boolean;
    get daysWithData(): number;
    /** Ein Stand mit genau diesen Optionen und dieser Zeitzone ist da (auch vom Vortag) */
    ready(timezone: string, options: LoadProfileOptions): boolean;
    /** Erwartete Leistung [W] zur Zeit `ts`; ohne Stand 0 */
    powerAt(ts: number): number;
    /** Lädt bei Bedarf und wartet darauf */
    refresh(ctx: AddonContext, now: number, timezone: string, options: LoadProfileOptions): Promise<void>;
    /** Startet das Laden bei Bedarf im Hintergrund und kehrt sofort zurück */
    request(ctx: AddonContext, now: number, timezone: string, options: LoadProfileOptions): void;
    private start;
    private load;
}
/** Schlüssel in Gruppen, deren kommagetrennte Liste höchstens `max` Zeichen lang ist */
export declare function keyGroups(keys: readonly string[], max?: number): string[][];

// ── worker/log-state.d.ts ──
import type { Logger } from "../logger.js";
/** Änderbarer Level, den der Logger und alle `child` teilen */
export interface LogLevelState {
    debug: boolean;
}
/** Merkt sich den Level-Zustand eines Loggers (Wurzel und jedes `child`) */
export declare function registerLogState(logger: Logger, state: LogLevelState): void;
/**
 * Schreibt `logger.debug` gerade Zeilen? Unbekannte Logger (Tests, eigene Implementierungen)
 * gelten als debug aktiv.
 */
export declare function isDebugEnabled(logger: Logger): boolean;

// ── worker/planning.d.ts ──
import { QUARTER_MS } from "../schema/history.js";
import type { ImageSlot } from "../schema/strategy.js";
export { QUARTER_MS };
/** Viertelstunde (am Anfang bzw. Ende angeschnitten) mit Preis in ct/kWh, ohne Tarif `null` */
export interface PlannedSlot {
    start: number;
    end: number;
    price: number | null;
}
/** Viertelstunden zwischen `now` und `end` mit dem Preis des Tarif-Slots an ihrem Beginn */
export declare function quarters(now: number, end: number, tariff: readonly ImageSlot[]): PlannedSlot[];
/**
 * Günstigste Viertelstunden, bis `missingMs` gedeckt ist, aufsteigend nach Zeit. Bei gleichem Preis
 * gewinnt die spätere (die PV kann bis dahin noch liefern); ohne Preis kommen sie zuletzt, dann
 * ebenfalls die späteren zuerst. Ganz ohne Preise sind das die spätesten Viertelstunden.
 */
export declare function cheapestSlots(slots: readonly PlannedSlot[], missingMs: number): PlannedSlot[];

// ── worker/polling.d.ts ──
import type { DeviceContext, DeviceHandle } from "../worker.js";
export interface Polling {
    /** Fragt sofort ab (z. B. nach einem Befehl); wartet auf eine laufende Abfrage */
    now(): Promise<void>;
    stop(): void;
}
/**
 * Ruft `poll` sofort und danach alle `intervalMs` (Uhr-Zeit) auf. Wirft `poll`, meldet das Gerät
 * `error` mit der Fehlermeldung und loggt den Beginn als `warn` (Folgefehler mit anderer Meldung als
 * `debug`); der nächste Erfolg meldet `ok` und loggt das Ende mit der Zahl der Fehlschläge. Abfragen,
 * die länger als `intervalMs` dauern, stehen bei Beginn und Ende als `debug` im Log.
 */
export declare function startPolling(ctx: DeviceContext, intervalMs: number, poll: () => Promise<void>): Polling;
/** Befehle und „Verbindung testen“ eines abgefragten Geräts; `refresh` fragt sofort ab */
export type PolledExtras = (refresh: () => Promise<void>) => Pick<DeviceHandle, "command" | "test">;
/**
 * Handle eines Geräts, das im festen Takt abgefragt wird: `start` beginnt mit `startPolling`,
 * `stop` beendet es. `extras` ergänzt Befehle (danach `refresh`, damit die Bestätigung schnell
 * kommt) und den Verbindungstest.
 */
export declare function polledDevice(ctx: DeviceContext, intervalMs: number, poll: () => Promise<void>, extras?: PolledExtras): DeviceHandle;

// ── worker/runtime.d.ts ──
import type { AddonDefinition } from "../worker.js";
import { type RuntimeClock } from "./clock.js";
import type { CoreConnection } from "./transport.js";
/** `clock`: Uhr des Addons; im Test-Harness eine `FakeClock` statt der Core-Uhr */
export declare function startRuntime(definition: AddonDefinition, connection: CoreConnection, clock?: RuntimeClock): void;

// ── worker/transport.d.ts ──
/** Umgebungsvariable, mit der der Core einen Sidecar startet */
export declare const STDIO_ENV = "VOLTGATE_RPC";
export interface CoreConnection {
    send(text: string): void;
    onMessage(listener: (text: string) => void): void;
    /** Beendet das Addon (Worker-Thread bzw. Prozess) */
    exit(code: number): void;
}
/** null, wenn das Modul außerhalb des Cores geladen wird (Tests, Build) */
export declare function connectToCore(): CoreConnection | null;

// ── worker.d.ts ──
import type { Clock } from "./clock.js";
import { HttpError } from "./internal/errors.js";
import type { Logger } from "./logger.js";
import type { Scope } from "./schema/api/auth.js";
import type { DiscoveredDevice, MdnsService } from "./schema/discovery.js";
import type { Directive, Reason } from "./schema/control.js";
import type { VoltgateEvent } from "./schema/events.js";
import type { AddonHistoryQuery, HistoryImport, HistoryImportResult, HistorySeries } from "./schema/history.js";
import type { Location } from "./schema/system-settings.js";
import type { RouteMethod } from "./schema/rpc.js";
import type { SettingValue, SettingValues } from "./schema/settings-schema.js";
import type { StrategyImage, StrategyTargetInput } from "./schema/strategy.js";
import type { StrategyOutlook } from "./schema/outlook.js";
export type { Clock, TimerHandle } from "./clock.js";
export type { LogFields, Logger } from "./logger.js";
export type { SettingValue, SettingValues } from "./schema/settings-schema.js";
export type { DiscoveredDevice, MdnsService } from "./schema/discovery.js";
export { HttpError };
export type { BatteryMode, Directive, DirectiveKind, Reason } from "./schema/control.js";
export type { CoreEventName, VoltgateEvent } from "./schema/events.js";
export type { AddonHistoryQuery, HistoryImport, HistoryImportResult, HistorySeries, ImportDay, ImportQuarter, ImportSession, SeriesPoint, } from "./schema/history.js";
export { HISTORY_IMPORT_MAX_ROWS } from "./schema/history.js";
export type { OutlookSlot, OutlookStorage, StrategyOutlook } from "./schema/outlook.js";
export type { Location } from "./schema/system-settings.js";
export type { ImageCharger, ImageConsumer, ImageNode, ImageReading, ImageSlot, StrategyImage, StrategyTargetInput, } from "./schema/strategy.js";
export { polledDevice, startPolling, type PolledExtras, type Polling } from "./worker/polling.js";
export { changeLog, type ChangeFields, type ChangeLog, type ChangeOptions, } from "./worker/change-log.js";
export { failureLog, type FailureLog } from "./worker/failure-log.js";
export { chargerMaxPower, chargerMinPower, consumerOf, nodeOf, readingOf, storageOf, valueOf, type StorageParams, } from "./worker/image.js";
export { slotAt, slotEnergy, sumSlots, type ValueSlot } from "./slots.js";
export { cheapestSlots, QUARTER_MS, quarters, type PlannedSlot } from "./worker/planning.js";
export { buildLoadProfile, LoadProfile, type LoadProfileOptions, type LoadProfileTable, } from "./worker/load-profile.js";
export { addDays, atLocalTime, dayOf, endOfDay, parseTimeOfDay, startOfDay, timeOfDay, weekday, } from "./time.js";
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
    emit(name: string, text: Reason, data?: Record<string, unknown>, options?: EmitOptions): Promise<void>;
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
    message: {
        key: string;
        params?: Record<string, string | number>;
    };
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
    evaluate(image: StrategyImage, targets: StrategyTargetInput[], now: number, ctx: AddonContext): MaybePromise<Directive[]>;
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
    outlook?(target: StrategyTargetInput, image: StrategyImage, now: number, ctx: AddonContext): MaybePromise<StrategyOutlook | null>;
}
export interface AddonDefinition {
    start?(ctx: AddonContext): void | Promise<void>;
    stop?(): void | Promise<void>;
    routes?: RouteTable;
    devices?: Record<string, DeviceType<never>>;
    strategies?: Record<string, Strategy>;
    discover?: DiscoverDef;
}
export declare function reply(status: number, body?: unknown): RouteReply;
/** Definiert das Addon; im Worker bzw. Sidecar verbindet es sich mit dem Core */
export declare function defineAddon(definition: AddonDefinition): AddonDefinition;
