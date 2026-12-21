import type { ViewInfo } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { cardKeys, isAvailable, loadModules, needsPageReload } from "../src/addon-loader.js";
import { pagePath, parsePagePath } from "../src/routes.js";

const view = (addon: string, element: string, extra: Partial<ViewInfo> = {}): ViewInfo => ({
  addon,
  slot: "dashboard.card",
  element,
  module: `/addons/${addon}/1.0.0/${element}.js`,
  requires: [],
  order: 500,
  ...extra,
});

describe("addon-loader", () => {
  it("blendet Views mit fehlender Capability aus", () => {
    const tariff = view("a", "a-card", { requires: ["tariff.prices@1"] });
    expect(isAvailable(tariff, ["meter.power@1"])).toBe(false);
    expect(isAvailable(tariff, ["tariff.prices@1", "meter.power@1"])).toBe(true);
  });

  it("sortiert Karten samt „Heute“ nach der gespeicherten Reihenfolge, neue danach", () => {
    const views = [view("a", "a-one"), view("b", "b-two"), view("c", "c-new")];
    expect(cardKeys(views, true, [])).toEqual(["lead", "a/a-one", "b/b-two", "c/c-new"]);
    expect(cardKeys(views, true, ["b/b-two", "lead", "a/a-one"])).toEqual([
      "b/b-two",
      "lead",
      "a/a-one",
      "c/c-new",
    ]);
    expect(cardKeys(views, false, ["b/b-two", "lead"])).toEqual(["b/b-two", "a/a-one", "c/c-new"]);
  });

  it("lädt Module parallel und meldet Fehler pro Addon", async () => {
    customElements.define("ok-card", class extends HTMLElement {});
    const views = [view("ok", "ok-card"), view("broken", "broken-card"), view("empty", "empty-x")];
    const importer = (url: string) =>
      url.includes("broken") ? Promise.reject(new Error("SyntaxError")) : Promise.resolve({});
    const failed = await loadModules(views, importer);
    expect([...failed.keys()].sort()).toEqual(["broken", "empty"]);
    expect(failed.get("empty")).toBe("<empty-x> not defined");
  });

  it("lädt die Seite neu, wenn ein geladenes Element ein neues Modul bekommt", () => {
    customElements.define("dev-card", class extends HTMLElement {});
    const before = [view("dev", "dev-card"), view("other", "other-card")];
    const module = "/addons/dev/1.0.0-dev.2/dev-card.js";
    expect(needsPageReload(before, [view("dev", "dev-card", { module })])).toBe(true);
    expect(needsPageReload(before, before)).toBe(false);
    // Noch nicht definiert (z. B. Laden fehlgeschlagen): neu laden genügt
    expect(needsPageReload(before, [view("other", "other-card", { module })])).toBe(false);
  });

  it("bildet Seitenpfade hin und zurück", () => {
    expect(pagePath({ addon: "solar-page" })).toBe("/a/solar-page");
    expect(pagePath({ addon: "x", path: "detail" })).toBe("/a/x/detail");
    expect(parsePagePath("/a/x/detail")).toEqual({ addon: "x", path: "detail" });
    expect(parsePagePath("/settings")).toBeUndefined();
  });
});
