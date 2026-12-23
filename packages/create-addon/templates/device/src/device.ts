// Gerätetyp `__ID__-switch`: fragt alle 5 s ab, meldet switch@1 und meter.power@1, schaltet per Befehl
import { changeLog, polledDevice, type DeviceType, type TestResult } from "@voltgate/sdk/worker";
import { PlugClient } from "./client.js";

/** Namensraum der Texte (Addon-ID) */
const NS = "__ID__";

/** Takt der Abfrage (wie `pollInterval` im Manifest) */
export const POLL_MS = 5000;

/** Config des Geräts (Felder `config` im Manifest, mit Defaults); ein Typ, kein Interface */
export type SwitchConfig = {
  host: string;
  port: number;
};

export const plugSwitch: DeviceType<SwitchConfig> = {
  create(ctx, config) {
    const client = new PlugClient(config);
    const changes = changeLog(ctx.logger);
    // `ctx.provides`: was der Verbindungstest erkannt hat; nur diese Capabilities melden
    const poll = async () => {
      const status = await client.status();
      // Debug nur beim Wechsel, nie je Abfrage: eine Zeile, wenn `on` wechselt (Leistung steht dabei)
      changes.debug("plug status", { on: status.on, power: status.power }, { state: status.on });
      if (ctx.provides.includes("switch@1")) ctx.publish("switch@1", { on: status.on });
      if (ctx.provides.includes("meter.power@1"))
        ctx.publish("meter.power@1", { power: status.power, energyImport: status.energy });
    };
    return polledDevice(ctx, POLL_MS, poll, (refresh) => ({
      // Bestätigt ist der Befehl, sobald das Gerät den neuen Zustand meldet: deshalb sofort abfragen
      command: async (_capability, _name, args) => {
        await client.switch(args.on === true);
        await refresh();
      },
      test: () => testConnection(client),
    }));
  },
};

/**
 * „Verbindung testen“ im Dialog: Antwort mit Leistung oder Fehlermeldung. `provides` meldet, was
 * dieses Gerät kann (Teilmenge der `provides` im Manifest), `model` erscheint in Liste und Detail.
 */
export async function testConnection(client: PlugClient): Promise<TestResult> {
  try {
    const status = await client.status();
    const message = { key: `${NS}.test.ok`, params: { power: status.power } };
    return { ok: true, message, provides: ["switch@1", "meter.power@1"], model: "Example Plug" };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return { ok: false, message: { key: `${NS}.test.failed`, params: { error } } };
  }
}
