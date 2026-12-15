// Strategie-Addon Strompreis: Preisgrenze und Sollzeiten (siehe tariff.ts)
import { defineAddon } from "@voltgate/sdk/worker";
import { TariffStrategy } from "./tariff.js";

const tariff = new TariffStrategy();

export default defineAddon({
  strategies: { tariff },
  async start(ctx) {
    await tariff.runtime.load(ctx.kv);
  },
  async stop() {
    await tariff.runtime.flush();
  },
  routes: {
    "GET /plan/:node": {
      scope: "read",
      handler: (request) => ({ plan: tariff.plan(request.params.node ?? "") }),
    },
  },
});
