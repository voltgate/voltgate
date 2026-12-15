// Kontext eines Addons: Logger über RPC, Settings mit Benachrichtigung, KV im Core
import type { Clock } from "../clock.js";
import { errorMessage } from "../internal/errors.js";
import type { RpcChannel } from "../internal/rpc-channel.js";
import type { LogFields, Logger } from "../logger.js";
import type { HistoryImportResult, HistorySeries } from "../schema/history.js";
import type { AddonInit, LogEvent } from "../schema/rpc.js";
import type { Location } from "../schema/system-settings.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type { AddonContext, AddonKv, AddonSettings, UploadedFile } from "../worker.js";
import { EventHub } from "./events.js";

type Listener<T> = (value: T) => void;

/** Menge von Listenern; ein fehlerhafter Listener betrifft die anderen nicht */
export class Listeners<T> {
  private readonly listeners = new Set<Listener<T>>();

  constructor(private readonly onError: (err: unknown) => void) {}

  add(listener: Listener<T>): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  emit(value: T): void {
    for (const listener of [...this.listeners]) {
      try {
        const result: unknown = listener(value);
        if (result instanceof Promise) result.catch(this.onError);
      } catch (err) {
        this.onError(err);
      }
    }
  }
}

export interface ContextParts {
  ctx: AddonContext;
  setSettings(values: SettingValues): void;
  uploads: Listeners<UploadedFile>;
  events: EventHub;
}

export function createAddonContext(
  init: AddonInit,
  channel: RpcChannel,
  clock: Clock,
): ContextParts {
  const logger = createRpcLogger(channel, init.logLevel === "debug");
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
  return { ctx, setSettings: (values) => settings.set(values), uploads, events };
}

/** Standort, Historie und Übersetzung über RPC */
function coreAccess(channel: RpcChannel): Pick<AddonContext, "location" | "history" | "translate"> {
  return {
    location: () => channel.request<Location>("core.location", {}),
    history: {
      query: (query) => channel.request<HistorySeries>("history.query", query),
      import: (batch) => channel.request<HistoryImportResult>("history.import", batch),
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

/** Logger, der Zeilen als Ereignis `log` an den Core schickt (dort mit `addon=<id>`) */
export function createRpcLogger(channel: RpcChannel, debug: boolean, base: LogFields = {}): Logger {
  const method = (level: LogEvent["level"]) => (msg: string, fields?: LogFields) => {
    if (level === "debug" && !debug) return;
    channel.emit("log", { level, msg, fields: { ...base, ...fields } });
  };
  return {
    debug: method("debug"),
    info: method("info"),
    warn: method("warn"),
    error: method("error"),
    child: (fields) => createRpcLogger(channel, debug, { ...base, ...fields }),
  };
}
