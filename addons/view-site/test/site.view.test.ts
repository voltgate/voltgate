import type { DeviceInfo, Site } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import "@voltgate/ui";
import type { VoltgateForm } from "@voltgate/ui";
import { describe, expect, it, vi } from "vitest";
import "../src/views/site.js";
import type { SitePage } from "../src/views/site.js";

const device = (id: string, provides: string[]) => ({ id, name: id, provides }) as DeviceInfo;
const DEVICES = [device("zaehler", ["meter.power@1"]), device("akku", ["battery@1"])];

function context(site: Site, put = vi.fn()): ViewContext {
  const responses: Record<string, unknown> = {
    "/api/v1/site": site,
    "/api/v1/devices": { devices: DEVICES },
    "/api/v1/capabilities": { capabilities: [] },
  };
  const api = (path: string, init?: { method?: string; body?: unknown }) =>
    init?.method === "PUT" ? put(init.body) : Promise.resolve(responses[path]);
  return {
    api,
    t: (key: string) => key,
    theme: () => "light",
    onEnvChange: () => () => undefined,
  } as unknown as ViewContext;
}

async function mount(ctx: ViewContext): Promise<SitePage> {
  const el = document.createElement("view-site-page") as SitePage;
  el.ctx = ctx;
  document.body.append(el);
  await vi.waitFor(() => expect(el.site).toBeDefined());
  await el.updateComplete;
  return el;
}

const GRID: Site = {
  version: 1,
  nodes: [{ id: "netz", type: "grid", name: "Netz", parent: null, settings: {} }],
};

function formOf(el: SitePage): VoltgateForm {
  return el.shadowRoot!.querySelector<VoltgateForm>("voltgate-form")!;
}

function select(el: SitePage, key: string): HTMLSelectElement {
  const form = el.shadowRoot!.querySelector("voltgate-form")!;
  return form.shadowRoot!.querySelector<HTMLSelectElement>(`[data-key=${key}] select`)!;
}

async function choose(el: SitePage, key: string, value: string): Promise<void> {
  const control = select(el, key);
  control.value = value;
  control.dispatchEvent(new Event("change"));
  await el.updateComplete;
  await formOf(el).updateComplete;
}

describe("view-site-page", () => {
  it("baut das Formular beim Wechsel der Art neu auf", async () => {
    const el = await mount(context(GRID));
    el.shadowRoot!.querySelector<HTMLElement>("[data-add=netz]")!.click();
    await el.updateComplete;
    await formOf(el).updateComplete;
    const options = () => [...select(el, "device").options].map((o) => o.value).filter(Boolean);
    await choose(el, "type", "producer");
    expect(options()).toEqual(["zaehler"]);
    await choose(el, "type", "storage");
    expect(options()).toEqual(["akku"]);
  });

  it("zeigt Fehler des Cores am Knoten", async () => {
    const issue = { node: "netz", field: "device", code: "device-missing" };
    const put = vi.fn(() =>
      Promise.reject(
        Object.assign(new Error("x"), { code: "site-invalid", details: { issues: [issue] } }),
      ),
    );
    const el = await mount(context(GRID, put));
    el.nodes = [{ ...GRID.nodes[0], name: "Neu" }];
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>(".actions voltgate-button[variant=primary]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-issue=device-missing]")).not.toBeNull(),
    );
  });
});
