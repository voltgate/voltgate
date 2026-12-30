import type { Asset, StrategyInfo, StrategyTarget, SystemInfo } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Karte „Strategien“ im Gerätedetail ohne Core: `api` antwortet aus dem Test
interface Call {
  path: string;
  method?: string;
  body?: unknown;
}
const calls = vi.hoisted(() => ({ list: [] as Call[], reject: "" }));
vi.mock("../src/api.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/api.js")>();
  return {
    ...actual,
    api: (path: string, init: { method?: string; body?: unknown } = {}) => {
      calls.list.push({ path, ...init });
      const [, , , , addon = "", strategy = ""] = path.split("/");
      if (init.method === "PUT" && calls.reject === addon) {
        const fields = { priceLimit: { code: "max", params: { max: 1000 } } };
        return Promise.reject(new actual.ApiError(422, "settings-invalid", "", { fields }));
      }
      const body = init.body as { enabled: boolean; config: object } | undefined;
      return Promise.resolve(target(addon, strategy, body?.enabled ?? false, body?.config));
    },
  };
});

await import("@voltgate/ui");
await import("../src/pages/devices/strategies-card.js");
const { store, t } = await import("../src/store.js");
type StrategiesCard = import("../src/pages/devices/strategies-card.js").StrategiesCard;
type StrategyRow = import("../src/pages/devices/strategy-row.js").StrategyRow;

const SCHEMAS: Record<string, StrategyTarget["schema"]> = {
  "strategy-plan": { fields: [{ type: "number", key: "energyKwh", label: "e", default: 10 }] },
  "strategy-tariff": {
    fields: [{ type: "number", key: "priceLimit", label: "p", min: -100, max: 1000 }],
  },
};

function target(addon: string, strategy: string, enabled: boolean, config?: object) {
  const defaults = addon === "strategy-plan" ? { energyKwh: 10 } : {};
  return {
    ...{ addon, strategy, node: "wallbox", type: "consumer", enabled },
    ...{ config: config ?? defaults, schema: SCHEMAS[addon], directive: null },
  } as StrategyTarget;
}

function info(addon: string, id: string, priority: number): StrategyInfo {
  return {
    ...{ key: `${addon}/${id}`, addon, id, name: `${addon}.strategy.name`, description: null },
    ...{ uses: [], targets: ["consumer"], config: {}, priority, running: true, enabledTargets: [] },
  };
}

const ASSET = { id: "wallbox", function: "consumer", switchable: true } as Asset;
const STRATEGIES = [info("strategy-plan", "plan", 1), info("strategy-tariff", "tariff", 2)];

async function settle(element: StrategiesCard): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await element.updateComplete;
    for (const row of rows(element)) await row.updateComplete;
  }
}

async function mount(props: Partial<StrategiesCard> = {}): Promise<StrategiesCard> {
  const element = document.createElement("voltgate-device-strategies") as StrategiesCard;
  Object.assign(element, { asset: ASSET, strategies: STRATEGIES, admin: true }, props);
  document.body.append(element);
  await settle(element);
  return element;
}

const rows = (element: StrategiesCard) => [
  ...element.shadowRoot!.querySelectorAll<StrategyRow>("voltgate-device-strategy-row"),
];
const row = (element: StrategiesCard, key: string) =>
  element.shadowRoot!.querySelector<StrategyRow>(`[data-strategy="${key}"]`)!;
const inRow = (element: StrategiesCard, key: string, selector: string) =>
  row(element, key).shadowRoot!.querySelector<HTMLElement>(selector);
const footer = (element: StrategiesCard) =>
  element.shadowRoot!.querySelector<HTMLElement>('[data-testid="strategy-footer"]');
const footButton = (element: StrategiesCard, key: string) =>
  [...footer(element)!.querySelectorAll<HTMLElement>("voltgate-button")].find(
    (each) => each.textContent?.trim() === t(`shell.devices.strategies.${key}`),
  )!;
const puts = () => calls.list.filter((call) => call.method === "PUT");

async function expand(element: StrategiesCard, key: string): Promise<void> {
  inRow(element, key, "button.open")!.click();
  await settle(element);
}

async function typeNumber(element: StrategiesCard, key: string, value: string): Promise<void> {
  const form = inRow(element, key, "voltgate-form")!;
  const input = form.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  input.value = value;
  input.dispatchEvent(new Event("input"));
  await settle(element);
}

beforeEach(() => {
  calls.list = [];
  calls.reject = "";
  store.info = { session: { scope: "admin" } } as unknown as SystemInfo;
});
afterEach(() => document.body.replaceChildren());

describe("voltgate-device-strategies", () => {
  it("zeigt den Namen ohne die hausweite Nummer", async () => {
    const element = await mount({ strategies: [info("strategy-tariff", "tariff", 5)] });
    const name = inRow(element, "strategy-tariff/tariff", ".name");
    expect(name!.textContent).toBe(t("strategy-tariff.strategy.name"));
  });

  it("lädt die Ziele, Zeilen in der Reihenfolge; Aufklappen zeigt das Formular auch bei „Aus“", async () => {
    const element = await mount();
    expect(rows(element).map((each) => each.dataset.strategy)).toEqual([
      "strategy-plan/plan",
      "strategy-tariff/tariff",
    ]);
    const summary = inRow(element, "strategy-tariff/tariff", '[data-testid="strategy-summary"]');
    expect(summary!.textContent).toBe(t("shell.devices.strategies.off"));
    expect(inRow(element, "strategy-tariff/tariff", "voltgate-form")).toBeNull();
    await expand(element, "strategy-tariff/tariff");
    expect(inRow(element, "strategy-tariff/tariff", "voltgate-form")).not.toBeNull();
    expect(footer(element)!.textContent).toContain(t("shell.devices.strategies.allSaved"));
  });

  it("Schalter ändert nur den Entwurf und fordert eine Vorschau an; „Verwerfen“ setzt zurück", async () => {
    const element = await mount();
    const requests: unknown[] = [];
    element.addEventListener("voltgate-preview-request", (e) =>
      requests.push((e as CustomEvent).detail),
    );
    inRow(element, "strategy-tariff/tariff", '[data-testid="strategy-toggle"]')!.click();
    await settle(element);
    expect(puts()).toEqual([]);
    const unsaved = t("shell.devices.strategies.unsaved", {
      names: t("strategy-tariff.strategy.name"),
    });
    expect(footer(element)!.textContent).toContain(unsaved);
    expect(requests).toEqual([
      {
        body: { targets: { "strategy-tariff/tariff": { enabled: true, config: {} } } },
        savedChanged: false,
      },
    ]);
    footButton(element, "discard").click();
    await settle(element);
    expect(footer(element)!.textContent).toContain(t("shell.devices.strategies.allSaved"));
    expect(requests.at(-1)).toEqual({ body: { targets: {} }, savedChanged: false });
    const toggle = inRow(element, "strategy-tariff/tariff", '[data-testid="strategy-toggle"]');
    expect((toggle as HTMLElement & { checked: boolean }).checked).toBe(false);
  });

  it("„Übernehmen“ sendet nur geänderte Strategien und meldet „Gespeichert“", async () => {
    const element = await mount();
    await expand(element, "strategy-plan/plan");
    await typeNumber(element, "strategy-plan/plan", "20");
    footButton(element, "apply").click();
    await settle(element);
    expect(puts()).toEqual([
      {
        path: "/api/v1/strategies/strategy-plan/plan/targets/wallbox",
        method: "PUT",
        body: { enabled: false, config: { energyKwh: 20 } },
      },
    ]);
    expect(footer(element)!.textContent).toContain(t("shell.devices.strategies.saved"));
  });

  it("Fehler 422 am Feld und als Banner der Zeile; der Entwurf bleibt", async () => {
    calls.reject = "strategy-tariff";
    const element = await mount();
    await expand(element, "strategy-tariff/tariff");
    await typeNumber(element, "strategy-tariff/tariff", "5");
    footButton(element, "apply").click();
    await settle(element);
    expect(inRow(element, "strategy-tariff/tariff", "voltgate-banner")).not.toBeNull();
    const form = inRow(element, "strategy-tariff/tariff", "voltgate-form")!;
    expect(form.shadowRoot!.querySelector('[data-key="priceLimit"] .error')).not.toBeNull();
    expect(footer(element)!.textContent).toContain(
      t("shell.devices.strategies.unsaved", { names: t("strategy-tariff.strategy.name") }),
    );
  });

  it("ungültige Eingabe sperrt „Übernehmen“", async () => {
    const element = await mount();
    await expand(element, "strategy-tariff/tariff");
    await typeNumber(element, "strategy-tariff/tariff", "5000");
    expect(footButton(element, "apply").hasAttribute("disabled")).toBe(true);
  });

  it("nur lesend: ohne Schalter und Fußzeile, Formular gesperrt", async () => {
    const element = await mount({ readonly: true });
    expect(inRow(element, "strategy-plan/plan", '[data-testid="strategy-toggle"]')).toBeNull();
    expect(footer(element)).toBeNull();
    await expand(element, "strategy-plan/plan");
    expect(inRow(element, "strategy-plan/plan", "voltgate-form")!.hasAttribute("readonly")).toBe(
      true,
    );
  });

  it("ohne Erlaubnis: Hinweis, für den Admin mit Knopf zum Schalter", async () => {
    const element = await mount({ lock: "admin" });
    const lock = element.shadowRoot!.querySelector('[data-testid="strategy-locked"]')!;
    expect(lock.textContent).toContain(t("shell.devices.lock.text"));
    let focused = false;
    element.addEventListener("voltgate-focus-switchable", () => (focused = true));
    lock.querySelector<HTMLElement>("voltgate-button")!.click();
    expect(focused).toBe(true);
    const user = await mount({ lock: "user" });
    const note = user.shadowRoot!.querySelector('[data-testid="strategy-locked"]')!;
    expect(note.textContent).toContain(t("shell.devices.lock.user"));
    expect(note.querySelector("voltgate-button")).toBeNull();
  });
});
