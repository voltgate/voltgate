// Kontext eines Addons: Logger über RPC, Settings mit Benachrichtigung, KV im Core
import type { Clock } from "../clock.js";
import { errorMessage } from "../internal/errors.js";
import { Listeners as GuardedListeners } from "../internal/listeners.js";
import type { RpcChannel } from "../internal/rpc-channel.js";
import type { LogFields, Logger } from "../logger.js";
import type { HistoryImportResult, HistorySeries } from "../schema/history.js";
import type { AddonInit, LogEvent } from "../schema/rpc.js";
import type { Location } from "../schema/system-settings.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type { AddonContext, AddonKv, AddonSettings, UploadedFile } from "../worker.js";
import { EventHub } from "./events.js";
import { registerLogState, type LogLevelState } from "./log-state.js";

export type { LogLevelState } from "./log-state.js";

type Listener<T> = (value: T) => void;

// Hülle um die gemeinsame Klasse aus `internal/`: Die Typen dieser Datei stehen im API-Snapshot
// `api/sdk.d.ts` und bleiben deshalb gleich
/** Menge von Listenern; ein fehlerhafter Listener betrifft die anderen nicht */
export class Listeners<T> {
  private readonly listeners: GuardedListeners<T>;

  constructor(private readonly onError: (err: unknown) => void) {
    this.listeners = new GuardedListeners(this.onError);
  }

  add(listener: Listener<T>): () => void {
    return this.listeners.add(listener);
  }

  emit(value: T): void {
    this.listeners.notify(value);
  }
}

export interface ContextParts {
  ctx: AddonContext;
  setSettings(values: SettingValues): void;
  /** Level des Cores zur Laufzeit (RPC-Ereignis `log.level`) */
  setLogLevel(level: AddonInit["logLevel"]): void;
  uploads: Listeners<UploadedFile>;
  events: EventHub;
}

export function createAddonContext(
  init: AddonInit,
  channel: RpcChannel,
  clock: Clock,
): ContextParts {
  const { logger, setLogLevel } = levelledLogger(channel, init.logLevel);
  const report = (err: unknown) => logger.error("listener failed", { error: errorMessage(err) });
  const settings = new SettingsStore(init.settings, new Listeners(report));
  const uploads = new Listeners<UploadedFile>(report);
  const events = new EventHub(channel, logger);
  const ctx: AddonContext = {
    ...{ id: init.id, version: init.version, dataDir: init.dataDir },
    ...{ logger, clock, settings: settings.api, kv: createKv(channel) },
    onUpload: (listener) => uploads.add(listener),
    ...coreAccess(channel),
    events: events.api,
  };
  return { ctx, setSettings: (values) => settings.set(values), setLogLevel, uploads, events };
}

/** Logger mit dem Level aus `init`, änderbar über `setLogLevel` */
function levelledLogger(channel: RpcChannel, initial: AddonInit["logLevel"]) {
  const state: LogLevelState = { debug: initial === "debug" };
  const setLogLevel = (level: AddonInit["logLevel"]) => void (state.debug = level === "debug");
  return { logger: createRpcLogger(channel, state), setLogLevel };
}

/** Standort, Historie, Zustellung und Übersetzung über RPC */
function coreAccess(
  channel: RpcChannel,
): Pick<AddonContext, "location" | "history" | "notifications" | "translate"> {
  return {
    location: () => channel.request<Location>("core.location", {}),
    history: {
      query: (query) => channel.request<HistorySeries>("history.query", query),
      import: (batch) => channel.request<HistoryImportResult>("history.import", batch),
    },
    notifications: {
      status: async (channels) =>
        void (await channel.request("notifications.status", { channels })),
    },
    translate: async (lang, texts) =>
      (await channel.request<{ texts: string[] }>("i18n.translate", { lang, texts })).texts,
  };
}

class SettingsStore {
  readonly api: AddonSettings;

  constructor(
    private values: SettingValues,
    private readonly listeners: Listeners<SettingValues>,
  ) {
    this.api = {
      get: (key) => (Object.hasOwn(this.values, key) ? this.values[key] : undefined) as never,
      all: () => ({ ...this.values }),
      onChange: (listener) => this.listeners.add(listener),
    };
  }

  set(values: SettingValues): void {
    this.values = { ...values };
    this.listeners.emit({ ...values });
  }
}

function createKv(channel: RpcChannel): AddonKv {
  return {
    get: async <T>(key: string) => (await channel.request<{ value?: T }>("kv.get", { key })).value,
    set: async (key, value) => void (await channel.request("kv.set", { key, value })),
    delete: async (key) => void (await channel.request("kv.delete", { key })),
  };
}

/**
 * Logger, der Zeilen als Ereignis `log` an den Core schickt (dort mit `addon=<id>`); `debug` wird
 * schon hier verworfen, solange der Level des Cores `info` ist
 */
export function createRpcLogger(
  channel: RpcChannel,
  state: LogLevelState,
  base: LogFields = {},
): Logger {
  const method = (level: LogEvent["level"]) => (msg: string, fields?: LogFields) => {
    if (level === "debug" && !state.debug) return;
    channel.emit("log", { level, msg, fields: { ...base, ...fields } });
  };
  const logger: Logger = {
    debug: method("debug"),
    info: method("info"),
    warn: method("warn"),
    error: method("error"),
    child: (fields) => createRpcLogger(channel, state, { ...base, ...fields }),
  };
  registerLogState(logger, state);
  return logger;
}
