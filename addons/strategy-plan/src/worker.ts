// Strategie-Addon Ladeplan: Energie bis zu einer Uhrzeit mit PV-Prognose und Tarif (siehe strategy.ts)
import { defineAddon } from "@voltgate/sdk/worker";
import { PlanStrategy } from "./strategy.js";

const plan = new PlanStrategy();

export default defineAddon({
  strategies: { plan },
  async start(ctx) {
    await plan.store.load(ctx.kv);
  },
  async stop() {
    await plan.store.flush();
  },
  routes: {
    "GET /plan/:node": {
      scope: "read",
      handler: (request) => ({ plan: plan.status(request.params.node ?? "") }),
    },
  },
});
