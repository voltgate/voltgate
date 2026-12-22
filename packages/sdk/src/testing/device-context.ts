// DeviceContext für Tests von Gerätetypen: sammelt gemeldete Werte und Zustände, KV im Speicher
import type { DeviceContext } from "../worker.js";
import { createTestAddonContext, type TestAddonOptions } from "./addon-context.js";

export interface TestDeviceContext extends DeviceContext {
  /** Alle `publish`-Aufrufe in Reihenfolge; `ts` = Zeitpunkt der Messung bzw. die Uhr */
  published: { capability: string; values: Record<string, unknown>; ts: number }[];
  /** Alle `status`-Aufrufe in Reihenfolge */
  statuses: { state: "ok" | "error"; message?: string }[];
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

export function createTestDeviceContext(options: TestDeviceOptions = {}): TestDeviceContext {
  const addon = createTestAddonContext(options);
  const { clock, logger, kvData, lines } = addon;
  const published: TestDeviceContext["published"] = [];
  const statuses: TestDeviceContext["statuses"] = [];
  const identities: string[] = [];
  return {
    ...{ id: options.id ?? "test-device", type: options.type ?? "test", logger, clock, addon },
    provides: [...(options.provides ?? [])],
    ...{ published, statuses, identities, kvData, lines },
    publish: (capability, values, options) =>
      void published.push({ capability, values, ts: options?.ts ?? clock.now() }),
    status: (state, message) => void statuses.push({ state, message }),
    identity: (value) => void identities.push(value),
    latest: (capability) =>
      published
        .filter((entry) => entry.capability === capability)
        .reduce<Record<string, unknown>>((all, entry) => ({ ...all, ...entry.values }), {}),
  };
}
