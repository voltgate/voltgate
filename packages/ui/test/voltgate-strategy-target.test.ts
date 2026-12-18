import type { StrategyTarget } from "@voltgate/sdk/schema";
import type { ViewApiInit, ViewContext } from "@voltgate/sdk/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/index.js";
import type { VoltgateForm } from "../src/voltgate-form.js";
import type { VoltgateStrategyTarget } from "../src/voltgate-strategy-target.js";

const TARGET: StrategyTarget = {
  addon: "strategy-x",
  strategy: "x",
  node: "heizstab",
  type: "consumer",
  enabled: false,
  config: { limit: 10, partner: [] },
  schema: {
    fields: [
      { type: "number", key: "limit", label: "x.limit", min: 0 },
      { type: "nodeRef", key: "partner", label: "x.partner", nodeType: "consumer", multiple: true },
    ],
  },
  directive: null,
};

function fakeCtx(api: (path: string, init?: ViewApiInit) => unknown): ViewContext {
  return {
    addon: { id: "strategy-x", settings: {} },
    subscribe: () => () => undefined,
    api: async <T>(path: string, init?: ViewApiInit) => (await api(path, init)) as T,
    navigate: () => undefined,
    t: (key) => key,
    locale: () => "de",
    theme: () => "light",
    timezone: () => "Europe/Berlin",
    houseName: () => null,
    onEnvChange: () => () => undefined,
    session: () => ({ authenticated: true, scope: "admin", user: null, switchable: "all" }),
    canSwitch: () => true,
    canSetTarget: () => true,
  };
}

const SITE = {
  version: 1,
  nodes: [
    { id: "netz", type: "grid", name: "Netz", parent: null, settings: {} },
    { id: "heizstab", type: "consumer", name: "Heizstab", parent: "netz", settings: {} },
    { id: "pumpe", type: "consumer", name: "Pumpe", parent: "netz", settings: {} },
  ],
};

async function mount(api: (path: string, init?: ViewApiInit) => unknown, readonly = false) {
  const element = document.createElement("voltgate-strategy-target") as VoltgateStrategyTarget;
  element.ctx = fakeCtx(api);
  element.readonly = readonly;
  element.strategy = "strategy-x/x";
  element.node = "heizstab";
  element.heading = "x.name";
  const seen: StrategyTarget[] = [];
  element.addEventListener("strategy-target", (event) =>
    seen.push((event as CustomEvent<StrategyTarget>).detail),
  );
  document.body.append(element);
  await vi.waitFor(() => expect(element.shadowRoot?.querySelector("voltgate-card")).not.toBeNull());
  return { element, seen };
}

afterEach(() => document.body.replaceChildren());

describe("voltgate-strategy-target", () => {
  it("lädt das Ziel, zeigt das Formular nach „aktiv“ und speichert", async () => {
    const calls: { path: string; init?: ViewApiInit }[] = [];
    const { element, seen } = await mount((path, init) => {
      calls.push({ path, init });
      if (path === "/api/v1/site") return SITE;
      if (init?.method === "PUT") return { ...TARGET, ...(init.body as object) };
      return TARGET;
    });
    const root = element.shadowRoot!;
    expect(root.querySelector("voltgate-form")).toBeNull();
    const toggle = root.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event("change"));
    await element.updateComplete;
    const form = root.querySelector<VoltgateForm>("voltgate-form")!;
    expect(form.nodes.map((node) => node.value)).toEqual(["netz", "heizstab", "pumpe"]);

    root.querySelector<HTMLElement>("voltgate-button")!.click();
    await vi.waitFor(() => expect(root.querySelector(".success")).not.toBeNull());
    expect(calls.at(-1)).toEqual({
      path: "/api/v1/strategies/strategy-x/x/targets/heizstab",
      init: { method: "PUT", body: { enabled: true, config: { limit: 10, partner: [] } } },
    });
    expect(seen.map((target) => target.enabled)).toEqual([false, true]);
  });

  it("readonly: Kurzinfo und Hinweis mit Schloss, ohne Schalter, Formular und Speichern", async () => {
    const { element, seen } = await mount(
      (path) => (path === "/api/v1/site" ? SITE : { ...TARGET, enabled: true }),
      true,
    );
    const root = element.shadowRoot!;
    expect(root.querySelector("slot")).not.toBeNull();
    expect(root.querySelector("[data-testid=readonly]")?.textContent).toContain("admin");
    expect(root.querySelector("input[type=checkbox]")).toBeNull();
    expect(root.querySelector("voltgate-form")).toBeNull();
    expect(root.querySelector("voltgate-button")).toBeNull();
    expect(seen.map((target) => target.enabled)).toEqual([true]);
  });

  it("markiert Felder bei `settings-invalid`", async () => {
    const { element } = await mount((path, init) => {
      if (path === "/api/v1/site") return SITE;
      if (init?.method !== "PUT") return { ...TARGET, enabled: true };
      throw Object.assign(new Error("invalid"), {
        status: 400,
        code: "settings-invalid",
        details: { fields: { partner: { code: "option" } } },
      });
    });
    const root = element.shadowRoot!;
    root.querySelector<HTMLElement>("voltgate-button")!.click();
    await vi.waitFor(() => expect(root.querySelector(".error")).not.toBeNull());
    expect(root.querySelector<VoltgateForm>("voltgate-form")!.errors).toEqual({
      partner: { code: "option" },
    });
  });
});
