// RPC zwischen Core und Addon (Worker über MessagePort, Sidecar über stdio als JSON-Zeilen)
import Type, { type Static, type TSchema } from "typebox";
import { Scope } from "./api/auth.js";
import { DeviceConfigure, DeviceId, DeviceIdentityValue, DeviceTestResult } from "./api/devices.js";
import { CapabilityId } from "./capabilities.js";
import { Reason } from "./control.js";
import { IdentifyResult, MdnsService, ScanResult } from "./discovery.js";
import { EventEmit, EventPattern, VoltgateEvent } from "./events.js";
import { AddonHistoryQuery, HistoryImport, HistoryImportResult, HistorySeries } from "./history.js";
import { StrategyOutlook, StrategyOutlookRequest } from "./outlook.js";
import { SettingValues } from "./settings-schema.js";
import { StrategyEvaluate, StrategyEvaluateResult } from "./strategy.js";
import { Location } from "./system-settings.js";

/** Größte Nachricht in beide Richtungen (JSON-Text) */
export const RPC_MAX_MESSAGE_BYTES = 1024 * 1024;

export const RpcRequest = Type.Object({
  type: Type.Literal("request"),
  id: Type.Integer({ minimum: 1 }),
  method: Type.String({ maxLength: 100 }),
  params: Type.Optional(Type.Unknown()),
});

export const RpcErrorBody = Type.Object({
  code: Type.String(),
  message: Type.String(),
  details: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type RpcErrorBody = Static<typeof RpcErrorBody>;

export const RpcResponse = Type.Object({
  type: Type.Literal("response"),
  id: Type.Integer({ minimum: 1 }),
  result: Type.Optional(Type.Unknown()),
  error: Type.Optional(RpcErrorBody),
});

export const RpcEvent = Type.Object({
  type: Type.Literal("event"),
  event: Type.String({ maxLength: 100 }),
  payload: Type.Optional(Type.Unknown()),
});

/** Heartbeat des Watchdogs: der Core sendet `ping`, das Addon antwortet mit `pong` */
export const RpcPing = Type.Object({ type: Type.Literal("ping"), seq: Type.Integer() });
export const RpcPong = Type.Object({ type: Type.Literal("pong"), seq: Type.Integer() });

export const RpcMessage = Type.Union([RpcRequest, RpcResponse, RpcEvent, RpcPing, RpcPong]);
export type RpcMessage = Static<typeof RpcMessage>;

export const RouteMethod = Type.Union([
  Type.Literal("GET"),
  Type.Literal("POST"),
  Type.Literal("PUT"),
  Type.Literal("PATCH"),
  Type.Literal("DELETE"),
]);
export type RouteMethod = Static<typeof RouteMethod>;

/** Route eines Addons unter `/api/v1/addons/<id>/routes<path>`; `:name` ist ein Parameter */
export const RouteDecl = Type.Object({
  method: RouteMethod,
  path: Type.String({ pattern: "^(/[A-Za-z0-9._~:-]*)+$", maxLength: 200 }),
  scope: Scope,
});
export type RouteDecl = Static<typeof RouteDecl>;

/** Erste Nachricht des Cores: alles, was das Addon zum Start braucht */
export const AddonInit = Type.Object({
  id: Type.String(),
  version: Type.String(),
  dataDir: Type.String(),
  settings: SettingValues,
  logLevel: Type.Union([Type.Literal("info"), Type.Literal("debug")]),
  clock: Type.Object({ now: Type.Number(), timeScale: Type.Number() }),
});
export type AddonInit = Static<typeof AddonInit>;

export const AddonReady = Type.Object({ routes: Type.Array(RouteDecl, { maxItems: 100 }) });
export type AddonReady = Static<typeof AddonReady>;

export const HttpRequest = Type.Object({
  method: RouteMethod,
  /** Pfad der Route (Muster), z. B. `/items/:id` */
  route: Type.String(),
  path: Type.String(),
  params: Type.Record(Type.String(), Type.String()),
  query: Type.Record(Type.String(), Type.String()),
  body: Type.Optional(Type.Unknown()),
});
export type HttpRequest = Static<typeof HttpRequest>;

export const HttpResponse = Type.Object({
  status: Type.Integer({ minimum: 200, maximum: 599 }),
  body: Type.Optional(Type.Unknown()),
});
export type HttpResponse = Static<typeof HttpResponse>;

export const LogEvent = Type.Object({
  level: Type.Union([
    Type.Literal("debug"),
    Type.Literal("info"),
    Type.Literal("warn"),
    Type.Literal("error"),
  ]),
  msg: Type.String({ maxLength: 2000 }),
  fields: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type LogEvent = Static<typeof LogEvent>;

const KvKey = Type.String({ minLength: 1, maxLength: 200 });
const Values = Type.Record(Type.String(), Type.Unknown());
const Empty = Type.Object({});

/** Beschreibung einer Methode oder eines Ereignisses für den Snapshot `api/rpc.json` */
export interface RpcEntry {
  params: TSchema;
  result?: TSchema;
  description: string;
}

/** Methoden und Ereignisse nach Richtung; die Tabelle ist Teil der versionierten Addon-API */
export const RPC_METHODS = {
  /** Anfragen des Addons an den Core */
  core: {
    "kv.get": {
      params: Type.Object({ key: KvKey }),
      result: Type.Object({ value: Type.Optional(Type.Unknown()) }),
      description: "Read a value of the addon KV store",
    },
    "kv.set": {
      params: Type.Object({ key: KvKey, value: Type.Unknown() }),
      result: Empty,
      description: "Write a value (max. 1 MB per addon)",
    },
    "kv.delete": {
      params: Type.Object({ key: KvKey }),
      result: Empty,
      description: "Delete a value",
    },
    "core.location": {
      params: Empty,
      result: Location,
      description:
        'Location and time zone from the system settings; latitude and longitude only with permissions.location "read", otherwise null',
    },
    "history.query": {
      params: AddonHistoryQuery,
      result: HistorySeries,
      description: "Aggregated history series (15m or 1d, at most 31 days), read only",
    },
    "history.import": {
      params: HistoryImport,
      result: HistoryImportResult,
      description:
        "Write 15m energy, daily energy and sessions (permissions.history: write); existing rows are skipped",
    },
    "events.subscribe": {
      params: Type.Object({ patterns: Type.Array(EventPattern, { maxItems: 50 }) }),
      result: Empty,
      description: "Replace the event subscription (names, prefix.* or *); events arrive as event",
    },
    "events.emit": {
      params: EventEmit,
      result: Empty,
      description: "Send an own event; the core prefixes the name with <addon-id>.",
    },
    "notifications.status": {
      params: Type.Object({ channels: Type.Integer({ minimum: 0 }) }),
      result: Empty,
      description:
        "This addon delivers notifications and respects VoltgateEvent.notify; channels = how many of its channels accept device notifications (report after start and on every change)",
    },
    "i18n.translate": {
      params: Type.Object({
        lang: Type.String({ maxLength: 20 }),
        texts: Type.Array(Reason, { maxItems: 50 }),
      }),
      result: Type.Object({ texts: Type.Array(Type.String()) }),
      description: "Translate texts of all namespaces (core and addons) into a language",
    },
  },
  /** Anfragen des Cores an das Addon */
  addon: {
    "http.request": {
      params: HttpRequest,
      result: HttpResponse,
      description: "Request to a declared route",
    },
    stop: {
      params: Empty,
      result: Empty,
      description: "Stop gracefully before the worker is terminated",
    },
    "device.configure": {
      params: DeviceConfigure,
      result: Empty,
      description:
        "Create or recreate a device and start it (also after a restart); provides = what the connection can do",
    },
    "device.remove": {
      params: Type.Object({ id: DeviceId }),
      result: Empty,
      description: "Stop and forget a device (deleted or disabled)",
    },
    "device.command": {
      params: Type.Object({
        id: DeviceId,
        capability: CapabilityId,
        name: Type.String(),
        args: Values,
      }),
      result: Empty,
      description: "Execute a command; the core waits for the reported state",
    },
    "device.test": {
      params: Type.Object({
        type: Type.String(),
        config: SettingValues,
        provides: Type.Array(CapabilityId),
      }),
      result: DeviceTestResult,
      description:
        "Test a config without saving it; provides = those of the type, the result names what the device can do",
    },
    "discover.identify": {
      params: MdnsService,
      result: IdentifyResult,
      description:
        "Identify an mDNS service of a type from discovery.mdns (null: not a device); type arrives in lower case",
    },
    "discover.scan": {
      params: Empty,
      result: ScanResult,
      description: "Search the network by own means (discovery.scan)",
    },
    "strategy.evaluate": {
      params: StrategyEvaluate,
      result: StrategyEvaluateResult,
      description: "Directives of a strategy for its enabled targets (every cycle, timeout 2 s)",
    },
    "strategy.outlook": {
      params: StrategyOutlookRequest,
      result: StrategyOutlook,
      description:
        "Optional: planned times and short info of a strategy for one saved or draft target over the next 24 h (on request, timeout 2 s), computed from target.config without changing state; without Strategy.outlook the runtime answers unknown-method",
    },
  },
  /** Ereignisse vom Addon an den Core */
  coreEvents: {
    ready: { params: AddonReady, description: "Addon started; routes are declared" },
    log: { params: LogEvent, description: "Log line with addon=<id>" },
    fatal: {
      params: Type.Object({ message: Type.String({ maxLength: 2000 }) }),
      description: "Start failed; the addon exits",
    },
    "datapoints.publish": {
      params: Type.Object({
        device: DeviceId,
        capability: CapabilityId,
        values: Values,
        ts: Type.Number(),
      }),
      description: "New values (all or some datapoints of a capability), time of the reading",
    },
    "device.status": {
      params: Type.Object({
        device: DeviceId,
        state: Type.Union([Type.Literal("ok"), Type.Literal("error")]),
        message: Type.Union([Type.String({ maxLength: 500 }), Type.Null()]),
      }),
      description: "Device reachable (ok) or not (error, datapoints get quality error)",
    },
    "device.identity": {
      params: Type.Object({ device: DeviceId, identity: DeviceIdentityValue }),
      description:
        "Fixed identity the device reports (MAC, serial); the core compares it with the stored one",
    },
  },
  /** Ereignisse vom Core an das Addon */
  addonEvents: {
    init: { params: AddonInit, description: "First message after start" },
    "settings.changed": {
      params: Type.Object({ values: SettingValues }),
      description: "Settings were saved",
    },
    "upload.received": {
      params: Type.Object({ path: Type.String(), name: Type.String(), size: Type.Integer() }),
      description: "File uploaded to dataDir/uploads",
    },
    "clock.sync": {
      params: Type.Object({ now: Type.Number(), timeScale: Type.Number() }),
      description: "Current core time",
    },
    event: {
      params: VoltgateEvent,
      description: "Event matching the subscription (events.subscribe)",
    },
    "log.level": {
      params: Type.Object({ level: Type.Union([Type.Literal("info"), Type.Literal("debug")]) }),
      description: "Log level of the core changed; debug lines are dropped in the worker at info",
    },
  },
} as const satisfies Record<string, Record<string, RpcEntry>>;
