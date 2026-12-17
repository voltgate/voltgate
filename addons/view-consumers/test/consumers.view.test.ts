import type { ConsumerList, ConsumerStatus } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import "@voltgate/ui";
import { describe, expect, it, vi } from "vitest";
import "../src/views/consumers.js";
import type { ConsumersPage } from "../src/views/consumers.js";
import type { ConsumerRow } from "../src/row.js";

const status = (
  id: string,
  priority: number,
  extra: Partial<ConsumerStatus> = {},
): ConsumerStatus => ({
  id,
  name: id.toUpperCase(),
  kind: "switch",
  device: id,
  priority,
  mode: "smart",
  on: false,
  power: 0,
  quality: "good",
  current: null,
  learnedPower: null,
  sessionEnergy: 0,
  reason: { key: "core.reason.waitingSurplus", params: { available: 400, need: 1800 } },
  reachable: true,
  manual: null,
  circuits: [],
  directive: null,
  ...extra,
});

const LIST: ConsumerList = { dryRun: true, consumers: [status("trockner", 2), status("auto", 1)] };

function context(api = vi.fn(() => Promise.resolve({}))): ViewContext {
  return {
    addon: { id: "view-consumers", settings: {} },
    subscribe: (_topic, _filter, callback) => {
      callback(LIST);
      return () => undefined;
    },
    api,
    navigate: vi.fn(),
    t: (key: string, params?: Record<string, string | number>) =>
      params ? `${key} ${JSON.stringify(params)}` : key,
    locale: () => "de",
    theme: () => "light",
    timezone: () => "Europe/Berlin",
    onEnvChange: () => () => undefined,
  } as ViewContext;
}

async function mount(ctx: ViewContext): Promise<ConsumersPage> {
  const el = document.createElement("view-consumers-page") as ConsumersPage;
  el.ctx = ctx;
  document.body.append(el);
  await el.updateComplete;
  return el;
}

const rows = (el: ConsumersPage) => [
  ...el.shadowRoot!.querySelectorAll<ConsumerRow>("view-consumers-row"),
];

describe("view-consumers-page", () => {
  it("zeigt Verbraucher nach Priorität mit Begründung und Banner im dry-run", async () => {
    const el = await mount(context());
    expect(el.shadowRoot!.querySelector("voltgate-banner")).not.toBeNull();
    const list = rows(el);
    expect(list.map((row) => row.getAttribute("data-consumer") ?? row.consumer.id)).toEqual([
      "auto",
      "trockner",
    ]);
    await list[0].updateComplete;
    expect(list[0].shadowRoot!.querySelector("[data-testid=reason]")?.textContent).toContain(
      "core.reason.waitingSurplus",
    );
  });

  it("setzt den Modus über die API", async () => {
    const api = vi.fn(() => Promise.resolve({}));
    const el = await mount(context(api));
    const row = rows(el)[0];
    await row.updateComplete;
    const modeSwitch = row.shadowRoot!.querySelector("voltgate-mode-switch")!;
    modeSwitch.dispatchEvent(new CustomEvent("voltgate-change", { detail: { value: "on" } }));
    expect(api).toHaveBeenCalledWith("/api/v1/consumers/auto/mode", {
      method: "PUT",
      body: { mode: "on" },
    });
  });

  it("speichert neue Prioritäten und öffnet das Detail", async () => {
    const api = vi.fn(() => Promise.resolve({ consumer: LIST.consumers[0], settings: {} }));
    const el = await mount(context(api));
    const sortable = el.shadowRoot!.querySelector("voltgate-sortable-list")!;
    sortable.dispatchEvent(
      new CustomEvent("voltgate-reorder", { detail: { order: ["trockner", "auto"] } }),
    );
    expect(api).toHaveBeenCalledWith("/api/v1/consumers/order", {
      method: "PUT",
      body: { order: ["trockner", "auto"] },
    });
    const row = rows(el)[0];
    await row.updateComplete;
    row.shadowRoot!.querySelector<HTMLButtonElement>("button.name")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("view-consumers-detail")).not.toBeNull();
  });

  it("zeigt Handschaltung mit Ablauf, „Jetzt Smart“ und „nicht erreichbar“", async () => {
    const api = vi.fn(() => Promise.resolve({}));
    const until = new Date(2026, 5, 22, 0, 0).getTime();
    const manual = { mode: "on" as const, since: 0, until };
    LIST.consumers = [
      status("auto", 1, { manual, on: true }),
      status("pumpe", 2, { reachable: false }),
    ];
    const el = await mount(context(api));
    const [auto, pumpe] = rows(el);
    await auto.updateComplete;
    const text = auto.shadowRoot!.querySelector("[data-testid=manual]")?.textContent ?? "";
    expect(text).toContain("view-consumers.manualUntil");
    expect(text).toContain('"time":"00:00"');
    auto.shadowRoot!.querySelector<HTMLElement>("[data-testid=manual] voltgate-button")!.click();
    expect(api).toHaveBeenCalledWith("/api/v1/consumers/auto/mode", {
      method: "PUT",
      body: { mode: "smart" },
    });
    await pumpe.updateComplete;
    expect(pumpe.shadowRoot!.querySelector("[data-testid=unreachable]")).not.toBeNull();
    expect(auto.shadowRoot!.querySelector("[data-testid=unreachable]")).toBeNull();
  });
});
