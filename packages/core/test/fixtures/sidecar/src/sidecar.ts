// Test-Sidecar: dieselbe SDK-Laufzeit wie im Worker, aber über stdio (VOLTGATE_RPC=stdio)
import { defineAddon } from "@voltgate/sdk/worker";

export default defineAddon({
  routes: {
    "GET /pid": { scope: "read", handler: () => ({ pid: process.pid }) },
    "GET /counter": {
      scope: "read",
      handler: async (_request, ctx) => {
        const counter = ((await ctx.kv.get<number>("counter")) ?? 0) + 1;
        await ctx.kv.set("counter", counter);
        return { counter };
      },
    },
  },
});
