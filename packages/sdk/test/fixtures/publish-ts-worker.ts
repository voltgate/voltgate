// Worker für den Harness-Test von `ctx.publish(…, {ts})` mit dem Manifest von `hello-worker`:
// `hello-plug` meldet beim Start drei Werte (jetzt, vor 40 s, 60 s in der Zukunft)
import { defineAddon } from "../../src/worker.js";

export default defineAddon({
  devices: {
    "hello-plug": {
      create: (ctx) => ({
        start: () => {
          const now = ctx.clock.now();
          ctx.publish("meter.power@1", { power: 1 });
          ctx.publish("meter.power@1", { power: 2 }, { ts: now - 40_000 });
          ctx.publish("meter.power@1", { power: 3 }, { ts: now + 60_000 });
        },
      }),
    },
  },
});
