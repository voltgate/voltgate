// Gerätetyp `__ID__-switch`: fragt alle 5 s ab, meldet switch@1 und meter.power@1, schaltet per Befehl
import { polledDevice, type DeviceType, type TestResult } from "@voltgate/sdk/worker";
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
    const poll = async () => {
      const status = await client.status();
      ctx.publish("switch@1", { on: status.on });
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

/** „Verbindung testen“ im Dialog: Antwort mit Leistung oder Fehlermeldung */
export async function testConnection(client: PlugClient): Promise<TestResult> {
  try {
    const status = await client.status();
    return { ok: true, message: { key: `${NS}.test.ok`, params: { power: status.power } } };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    return { ok: false, message: { key: `${NS}.test.failed`, params: { error } } };
  }
}
