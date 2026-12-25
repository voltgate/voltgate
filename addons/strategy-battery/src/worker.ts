// Strategie-Addon Batterie: „Netzladen nach Preis“ (price-charge.ts), „Schalten nach Ladestand“
// (soc-switch.ts) und „Netzladen nach Prognose“ nach Verbrauchsprofil, PV-Prognose und Preisen
// (forecast.ts). Halten, solange ein Verbraucher läuft, macht der Core am Speicher (→ ADR-039).
import { defineAddon } from "@voltgate/sdk/worker";
import { ForecastStrategy } from "./forecast.js";
import { PriceChargeStrategy } from "./price-charge.js";
import { SocSwitchStrategy } from "./soc-switch.js";

const forecast = new ForecastStrategy();

export default defineAddon({
  strategies: {
    battery: new PriceChargeStrategy(),
    socSwitch: new SocSwitchStrategy(),
    forecast,
  },
  async start(ctx) {
    await forecast.chargePower.load(ctx.kv);
  },
  async stop() {
    await forecast.chargePower.flush();
  },
});
