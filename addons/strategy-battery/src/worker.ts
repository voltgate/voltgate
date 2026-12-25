// Strategie-Addon Batterie: Speicher halten, Netzladen, Freigabe nach Ladestand (siehe battery.ts)
// und „Vorausschauend laden“ nach Verbrauchsprofil, PV-Prognose und Preisen (siehe forecast.ts)
import { defineAddon } from "@voltgate/sdk/worker";
import { BatteryStrategy } from "./battery.js";
import { ForecastStrategy } from "./forecast.js";

const forecast = new ForecastStrategy();

export default defineAddon({
  strategies: { battery: new BatteryStrategy(), forecast },
  async start(ctx) {
    await forecast.chargePower.load(ctx.kv);
  },
  async stop() {
    await forecast.chargePower.flush();
  },
});
