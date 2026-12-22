// Worker für den Test von `strategy.outlook` mit dem Manifest von `hello-worker`: Verbraucher eine
// Stunde ab jetzt in einer Stunde mit der Art aus der Config, Speicher nichts geplant (`null`),
// `stall` liefert einen ungültigen Slot
import type { OutlookSlot } from "../../src/worker.js";
import { defineAddon } from "../../src/worker.js";

const HOUR = 3_600_000;

export default defineAddon({
  strategies: {
    hello: {
      evaluate: () => [],
      outlook(target, _image, now) {
        if (target.type === "storage") return null;
        const kind = String(target.config.action) as OutlookSlot["kind"];
        if (target.config.stall === true)
          return { slots: [{ start: now, end: now, kind: "boost" as never }], note: null };
        const slot = { start: now + HOUR, end: now + 2 * HOUR, kind };
        return { slots: [slot], note: { key: "hello-worker.strategy.reason" } };
      },
    },
  },
});
