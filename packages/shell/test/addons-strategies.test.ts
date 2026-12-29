// Reiter „Strategien“: Reihenfolge über die Tastatur und Schalter des Addons
import type { StrategyInfo } from "@voltgate/sdk/schema";
import type { VoltgateToggle } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonsStrategies } from "../src/pages/addons/strategies.js";
import { addonInfo } from "./addon-fixtures.js";
import {
  alertText,
  answerDialog,
  ApiFailure,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  hold,
  idle,
  mount,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/addons/strategies.js");

const ORDER = "/api/v1/strategies/order";
const ENABLED = "/api/v1/addons/tariff/enabled";

const strategy = (addon: string, priority: number): StrategyInfo => ({
  ...{ key: `${addon}/main`, addon, id: "main", name: `${addon}.strategy`, description: null },
  ...{ uses: [], targets: ["consumer"], config: {}, priority, running: true, enabledTargets: [] },
});
const tariff = addonInfo("tariff", { strategies: ["main"] });
const plan = addonInfo("plan", { strategies: ["main"] });

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    "GET /api/v1/strategies": { strategies: [strategy("tariff", 1), strategy("plan", 2)] },
  });
});
afterEach(() => core.restore());

const open = (addons = [tariff, plan]) =>
  mount<AddonsStrategies>("voltgate-addons-strategies", { addons });
const order = (page: AddonsStrategies) =>
  findAll(page, "[data-strategy]").map((each) => each.dataset.strategy);
const toggleOf = (page: AddonsStrategies, selector: string) =>
  find<VoltgateToggle>(page, `${selector} voltgate-toggle`);

/** `tariff` greifen, eine Stelle verschieben, loslassen */
async function move(page: AddonsStrategies, step: "ArrowDown" | "ArrowUp"): Promise<void> {
  for (const key of [" ", step, " "]) {
    const handle = find(page, 'li[data-id="tariff/main"] .voltgate-sort-handle');
    handle.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    await idle();
  }
}

describe("voltgate-addons-strategies: Reihenfolge", () => {
  const moved = { order: ["plan/main", "tariff/main"] };

  it("speichert die neue Reihenfolge und zeigt den Stand des Cores", async () => {
    core.answer(`PUT ${ORDER}`, { strategies: [strategy("plan", 1), strategy("tariff", 2)] });
    const page = await open();
    expect(order(page)).toEqual(["tariff/main", "plan/main"]);
    await move(page, "ArrowDown");
    expect(core.writes()).toEqual([{ method: "PUT", path: ORDER, body: moved }]);
    expect(order(page)).toEqual(["plan/main", "tariff/main"]);
    expect(findAll(page, ".nr").map((each) => each.textContent)).toEqual(["1", "2"]);
  });

  it("sendet zwei schnelle Verschiebungen beide, die letzte Reihenfolge zuletzt", async () => {
    const release = hold(core, `PUT ${ORDER}`, {
      strategies: [strategy("tariff", 1), strategy("plan", 2)],
    });
    const page = await open();
    await move(page, "ArrowDown");
    await move(page, "ArrowUp");
    expect(core.writes().map((call) => call.body)).toEqual([
      moved,
      { order: ["tariff/main", "plan/main"] },
    ]);
    await release();
    expect(order(page)).toEqual(["tariff/main", "plan/main"]);
  });

  it("zeigt einen Fehler und lässt die Seite neu laden", async () => {
    core.answer(`PUT ${ORDER}`, new ApiFailure(404, "strategy-not-found"));
    const page = await open();
    const reload = vi.fn();
    page.addEventListener("voltgate-addons-reload", reload);
    await move(page, "ArrowDown");
    expect(alertText(page)).toBe(coreError("strategy-not-found"));
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe("voltgate-addons-strategies: Schalter", () => {
  it("schaltet das Addon aus und lädt die Strategien neu", async () => {
    const off = { ...tariff, enabled: false };
    core.answer(`PUT ${ENABLED}`, off);
    const page = await open();
    const replaced = vi.fn();
    page.addEventListener("voltgate-addon-replace", (event) =>
      replaced((event as CustomEvent).detail),
    );
    core.clear();
    await click(toggleOf(page, '[data-strategy="tariff/main"]'));
    expect(core.writes()).toEqual([{ method: "PUT", path: ENABLED, body: { enabled: false } }]);
    expect(replaced).toHaveBeenCalledExactlyOnceWith(off);
    expect(core.calls.at(-1)?.path).toBe("/api/v1/strategies");
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${ENABLED}`, { ...tariff, enabled: false });
    const page = await open();
    const toggle = toggleOf(page, '[data-strategy="tariff/main"]');
    await twice(() => toggle.click());
    expect(core.writes()).toEqual([{ method: "PUT", path: ENABLED, body: { enabled: false } }]);
    expect(toggle.checked).toBe(true);
    expect(toggleOf(page, '[data-strategy="plan/main"]').disabled).toBe(true);
    await release();
    expect(toggle.disabled).toBe(false);
  });

  it("springt bei einem Fehler zurück", async () => {
    core.answer(`PUT ${ENABLED}`, new ApiFailure(409, "dependency-in-use"));
    const page = await open();
    const toggle = toggleOf(page, '[data-strategy="tariff/main"]');
    await click(toggle);
    expect(alertText(page)).toBe(coreError("dependency-in-use"));
    expect(toggle.checked).toBe(true);
  });

  it("aktiviert ein inaktives Addon nur nach der Bestätigung", async () => {
    const off = { ...tariff, enabled: false, confirmRequired: true };
    core.answer("GET /api/v1/addons/tariff", off);
    core.answer("GET /api/v1/strategies", { strategies: [strategy("plan", 1)] });
    const page = await open([off, plan]);
    const toggle = toggleOf(page, "[data-addon=tariff]");
    await click(toggle);
    await answerDialog(page, false);
    expect(core.writes()).toEqual([]);
    expect(toggle.checked).toBe(false);
  });
});
