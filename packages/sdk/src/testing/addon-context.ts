// AddonContext für Tests: KV im Speicher, Standort und Historie als Vorgabe, Ereignisse zum Prüfen
import type { Clock } from "../clock.js";
import { eventMatches } from "../internal/events.js";
import type { Reason } from "../schema/control.js";
import type { VoltgateEvent } from "../schema/events.js";
import type { AddonHistoryQuery, HistorySeries } from "../schema/history.js";
import type { SettingValues } from "../schema/settings-schema.js";
import type { AddonPermissions } from "../schema/manifest.js";
import type { Location } from "../schema/system-settings.js";
import type { AddonContext, AddonEvents, AddonKv } from "../worker.js";
import { FakeClock, flushPromises } from "./fake-clock.js";
import { ImportedHistory } from "./history-import.js";
import { createTestLogger } from "./logfmt.js";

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
  emitted: { name: string; text: Reason; data: Record<string, unknown>; assets?: string[] }[];
  /** Über `notifications.status` gemeldete Zahlen der Kanäle */
  reportedChannels: number[];
  /** Ereignis an die passenden Listener geben und warten, bis sie fertig sind */
  deliver(event: VoltgateEvent): Promise<void>;
}

export const NO_LOCATION: Location = { lat: null, lon: null, timezone: "Europe/Berlin" };

/** Standort, wie ihn der Core einem Addon gibt: Koordinaten nur mit `permissions.location` */
export function locationFor(
  location: Location | undefined,
  permissions: AddonPermissions | undefined,
): Location {
  const full = location ?? NO_LOCATION;
  return permissions?.location === "read" ? full : { ...full, lat: null, lon: null };
}

export function createTestAddonContext(options: TestAddonOptions = {}): TestAddonContext {
  const clock = options.clock ?? new FakeClock();
  const { logger, lines } = createTestLogger();
  const kvData = new Map<string, unknown>();
  const events = testEvents();
  const imported = new ImportedHistory();
  const base = { id: "test-addon", version: "0.0.0", logger, clock, dataDir: "/nonexistent" };
  return {
    ...{ ...base, kv: testKv(kvData), settings: testSettings(options.settings ?? {}) },
    ...{ kvData, lines, emitted: events.emitted, deliver: events.deliver, events: events.api },
    ...{ imported, ...testNotifications() },
    onUpload: () => () => {},
    location: async () => locationFor(options.location, options.permissions),
    history: {
      query: async (query) => options.history?.(query) ?? emptySeries(query),
      import: async (batch) => imported.add(batch),
    },
    translate: async (lang, texts) => texts.map((t) => (options.translate ?? keyText)(lang, t)),
  };
}

/** Merkt sich die gemeldeten Zahlen der Kanäle */
function testNotifications(): Pick<TestAddonContext, "notifications" | "reportedChannels"> {
  const reportedChannels: number[] = [];
  const status = async (channels: number) => void reportedChannels.push(channels);
  return { notifications: { status }, reportedChannels };
}

function testKv(data: Map<string, unknown>): AddonKv {
  return {
    get: async <T>(key: string) => data.get(key) as T | undefined,
    set: async (key, value) => void data.set(key, structuredClone(value)),
    delete: async (key) => void data.delete(key),
  };
}

function testSettings(values: SettingValues): AddonContext["settings"] {
  return {
    get: <T>(key: string) => values[key] as T | undefined,
    all: () => values,
    onChange: () => () => {},
  };
}

function testEvents() {
  const listeners = new Set<{ pattern: string; listener: (event: VoltgateEvent) => unknown }>();
  const emitted: TestAddonContext["emitted"] = [];
  const api: AddonEvents = {
    on: (pattern, listener) => {
      const entry = { pattern, listener };
      listeners.add(entry);
      return () => void listeners.delete(entry);
    },
    emit: async (name, text, data = {}, { assets } = {}) =>
      void emitted.push({ name, text, data, ...(assets && { assets }) }),
  };
  const deliver = async (event: VoltgateEvent) => {
    const matching = [...listeners].filter((entry) => eventMatches(entry.pattern, event.event));
    await Promise.all(matching.map((entry) => entry.listener(event)));
    await flushPromises();
  };
  return { api, emitted, deliver };
}

/** Übersetzung in Tests: Schlüssel, mit Parametern als JSON */
export function keyText(_lang: string, text: Reason): string {
  return text.params ? `${text.key} ${JSON.stringify(text.params)}` : text.key;
}

/** Leere Reihen für jeden angefragten Schlüssel */
export function emptySeries(query: AddonHistoryQuery): HistorySeries {
  const keys = query.key.split(",");
  return { resolution: query.resolution, series: keys.map((key) => ({ key, points: [] })) };
}
