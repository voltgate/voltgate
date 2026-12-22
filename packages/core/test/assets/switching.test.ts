import { afterEach, describe, expect, it } from "vitest";
import { BUNDLED_DIR, setupAdmin, startTestCore, type TestCore } from "../helpers.js";

let core: TestCore | undefined;

afterEach(async () => {
  await core?.stop();
  core = undefined;
});

const sim = (type: string, name: string, provides?: string[]) => ({
  ...{ addon: "simulator", type, name, config: {} },
  ...(provides && { provides }),
});

/** Core mit Simulator; legt je Eintrag eine Verbindung mit einem Gerät an */
async function coreWith(entries: [device: object, asset: object][]) {
  core = await startTestCore({ bundledAddonsDir: BUNDLED_DIR });
  const c = core;
  const cookie = await setupAdmin(c);
  const headers = { cookie: `voltgate_session=${cookie}`, origin: "http://localhost:80" };
  for (const [device, asset] of entries) {
    const response = await c.app.inject({
      ...{ method: "POST", url: "/api/v1/assets", headers: { ...headers, host: "localhost:80" } },
      payload: { device, assets: [asset] },
    });
    expect(response.statusCode, response.body).toBe(201);
  }
  return c;
}

describe("AssetService.switching", () => {
  it("Verbraucher: allowed mit Erlaubnis, not-allowed ohne, unsupported ohne Schalter", async () => {
    const c = await coreWith([
      [sim("sim-switch", "A"), { function: "consumer", name: "Trockner", switchable: true }],
      [sim("sim-switch", "B"), { function: "consumer", name: "Pumpe" }],
      [sim("sim-house", "C"), { function: "consumer", name: "Hauslast" }],
    ]);
    expect(c.ctx.assets.switching("trockner")).toBe("allowed");
    expect(c.ctx.assets.switching("pumpe")).toBe("not-allowed");
    expect(c.ctx.assets.switching("hauslast")).toBe("unsupported");
  });

  it("Speicher: allowed mit battery.control@1, sonst unsupported; PV unsupported", async () => {
    const c = await coreWith([
      [sim("sim-battery", "A"), { function: "storage", name: "Speicher" }],
      [sim("sim-battery", "B", ["battery@1"]), { function: "storage", name: "Akku" }],
      [sim("sim-pv", "C"), { function: "producer", name: "PV" }],
    ]);
    expect(c.ctx.assets.switching("speicher")).toBe("allowed");
    expect(c.ctx.assets.switching("akku")).toBe("unsupported");
    expect(c.ctx.assets.switching("pv")).toBe("unsupported");
    expect(() => c.ctx.assets.switching("weg")).toThrow(/not found/);
  });
});
