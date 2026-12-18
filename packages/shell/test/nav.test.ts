import type { ViewInfo } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { isActive, moreRunItems, navModel, type NavItem } from "../src/nav.js";

const page = (addon: string, extra: Partial<ViewInfo> = {}): ViewInfo => ({
  addon,
  slot: "page",
  element: `${addon}-page`,
  module: `/addons/${addon}/1.0.0/page.js`,
  label: `${addon}.title`,
  requires: [],
  order: 500,
  ...extra,
});

const PAGES = [
  page("view-overview", { icon: "home" }),
  page("strategy-plan", { icon: "bolt" }),
  page("view-history", { icon: "chart" }),
  page("solar-page", { icon: "tree" }),
];

const paths = (items: NavItem[]) => items.map((item) => item.path);

describe("navModel", () => {
  it("zeigt dem Admin Betrieb mit Geräten und Verwaltung mit Zählern", () => {
    const model = navModel({ scope: "admin", pages: PAGES, deviceCount: 16, updateCount: 1 });
    expect(paths(model.run)).toEqual([
      "/overview",
      "/devices",
      "/history",
      "/a/strategy-plan",
      "/a/solar-page",
    ]);
    expect(model.run[1]).toMatchObject({ label: "shell.nav.devices", icon: "plug", count: 16 });
    expect(paths(model.admin)).toEqual(["/house", "/users", "/addons", "/settings"]);
    expect(model.admin.map((item) => [item.count, item.dot])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
      [1, true],
      [undefined, undefined],
    ]);
    expect(model.admin.map((item) => item.icon)).toEqual(["home", "users", "addons", "sliders"]);
    expect(model.admin[0]?.label).toBe("shell.nav.house");
  });

  it("zeigt ohne Admin keine Verwaltung, Geräte aber für alle", () => {
    for (const scope of ["read", "control", null] as const) {
      const model = navModel({ scope, pages: PAGES, deviceCount: 3, updateCount: 2 });
      expect(model.admin).toEqual([]);
      expect(model.run).toHaveLength(5);
      expect(model.run[1]).toMatchObject({ path: "/devices", count: 3 });
    }
  });

  it("User: nur Betrieb, mobil „Konto“ statt „Mehr“", () => {
    const model = navModel({
      scope: "read",
      role: "user",
      pages: PAGES,
      deviceCount: 3,
      updateCount: 0,
    });
    expect(model.admin).toEqual([]);
    expect(paths(model.mobile)).toEqual(["/overview", "/devices", "/history", "/account"]);
    expect(model.mobile[3]).toMatchObject({ label: "shell.nav.account", icon: "user" });
    const admin = navModel({
      scope: "admin",
      role: "admin",
      pages: [],
      deviceCount: 0,
      updateCount: 0,
    });
    expect(paths(admin.mobile).at(-1)).toBe("/more");
  });

  it("„Weitere Seiten“ eines Users: Addon-Seiten ohne Übersicht, Geräte und Verlauf", () => {
    const model = navModel({
      scope: "read",
      role: "user",
      pages: PAGES,
      deviceCount: 3,
      updateCount: 0,
    });
    expect(paths(moreRunItems(model))).toEqual(["/a/strategy-plan", "/a/solar-page"]);
    const plain = navModel({
      scope: "read",
      role: "user",
      pages: PAGES.filter((p) => p.addon.startsWith("view-")),
      deviceCount: 0,
      updateCount: 0,
    });
    expect(moreRunItems(plain)).toEqual([]);
  });

  it("bildet vier mobile Reiter: Übersicht, Geräte, Verlauf, Mehr", () => {
    for (const pages of [PAGES, []]) {
      const model = navModel({ scope: "read", pages, deviceCount: 0, updateCount: 0 });
      expect(paths(model.mobile)).toEqual(["/overview", "/devices", "/history", "/more"]);
    }
  });

  it("übersetzt alte Icon-Namen und setzt ein Symbol für Seiten ohne Icon", () => {
    const pages = [
      page("solar-page", { icon: "tree" }),
      page("x", {}),
      page("y", { icon: "star" }),
    ];
    const model = navModel({ scope: "read", pages, deviceCount: 0, updateCount: 0 });
    expect(model.run.slice(3).map((item) => item.icon)).toEqual(["layers", "tiles", "star"]);
    expect(model.run.map((item) => item.label).slice(0, 4)).toEqual([
      "shell.nav.overview",
      "shell.nav.devices",
      "shell.nav.history",
      "solar-page.title",
    ]);
  });
});

describe("isActive", () => {
  it("erkennt Unterpfade", () => {
    const model = navModel({ scope: "admin", pages: [], deviceCount: 0, updateCount: 0 });
    const active = (path: string) => paths(model.admin.filter((item) => isActive(item, path)));
    expect(active("/addons/marketplace")).toEqual(["/addons"]);
    expect(active("/addons/shelly")).toEqual(["/addons"]);
    expect(active("/settings/decisions")).toEqual(["/settings"]);
    expect(active("/users")).toEqual(["/users"]);
    expect(active("/devicesx")).toEqual([]);
  });
});
