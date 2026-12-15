// Strategie-Addon Batterie: Speicher halten, Netzladen, Freigabe nach Ladestand (siehe battery.ts)
import { defineAddon } from "@voltgate/sdk/worker";
import { BatteryStrategy } from "./battery.js";

export default defineAddon({
  strategies: { battery: new BatteryStrategy() },
});
