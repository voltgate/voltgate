// Die Karte im View-Harness (happy-dom): Werte aus dem Snapshot von `site.live` und neue Ereignisse
import type { SiteLive } from "@voltgate/sdk/schema";
import { loadViewMessages, renderView } from "@voltgate/sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import "../src/views/card.js";

// Vitest läuft im Projektordner (in happy-dom ist `import.meta.url` keine file-URL)
const ADDON = process.cwd();
const NS = "__ID__";

const node = (id: string, type: "grid" | "producer", power: number | null) => ({
  ...{ id, type, name: id, parent: null, power, quality: "good" as const },
});

const SITE: SiteLive = {
  ts: 0,
  home: 650,
  nodes: [node("netz", "grid", -1200), node("pv", "producer", 1850)],
};

afterEach(() => document.body.replaceChildren());

describe(`${NS}-card`, () => {
  it("zeigt Netz, PV und Haus", async () => {
    const messages = loadViewMessages(ADDON, NS, "de");
    const view = await renderView(`${NS}-card`, {}, { live: { "site.live": SITE }, messages });
    expect(view.text(`${NS}-grid`)).toBe("-1.200 W");
    expect(view.text(`${NS}-pv`)).toBe("1.850 W");
    expect(view.query("dt")?.textContent).toBe("Netz");
  });

  it("rendert bei neuen Werten neu", async () => {
    const view = await renderView(`${NS}-card`, {}, { live: { "site.live": SITE } });
    view.ctx.publish("site.live", { ...SITE, home: null });
    await view.update();
    expect(view.text(`${NS}-home`)).toBe("–");
  });
});
