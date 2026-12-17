import type { ViewInfo } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { isActive, navModel, type NavItem } from "../src/nav.js";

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
  page("view-consumers", { icon: "bolt" }),
  page("view-history", { icon: "chart" }),
  page("view-site", { icon: "tree" }),
];

const paths = (items: NavItem[]) => items.map((item) => item.path);

describe("navModel", () => {
  it("zeigt dem Admin Betrieb und Verwaltung mit Zählern", () => {
    const model = navModel({ scope: "admin", pages: PAGES, deviceCount: 16, updateCount: 1 });
    expect(paths(model.run)).toEqual([
      "/overview",
      "/history",
      "/a/view-consumers",
      "/a/view-site",
    ]);
    expect(paths(model.admin)).toEqual(["/devices", "/users", "/addons", "/settings"]);
    expect(model.admin.map((item) => [item.count, item.dot])).toEqual([
      [16, undefined],
      [undefined, undefined],
      [1, true],
      [undefined, undefined],
    ]);
    expect(model.admin.map((item) => item.icon)).toEqual(["plug", "users", "addons", "sliders"]);
  });

  it("zeigt ohne Admin keine Verwaltung", () => {
    for (const scope of ["read", "control", null] as const) {
      const model = navModel({ scope, pages: PAGES, deviceCount: 3, updateCount: 2 });
      expect(model.admin).toEqual([]);
      expect(model.run).toHaveLength(4);
    }
  });

  it("bildet vier mobile Reiter mit der ersten Addon-Seite", () => {
    const model = navModel({ scope: "read", pages: PAGES, deviceCount: 0, updateCount: 0 });
    expect(paths(model.mobile)).toEqual(["/overview", "/a/view-consumers", "/history", "/more"]);
  });

  it("nimmt ohne Addon-Seiten Geräte für den Admin, sonst entfällt der Reiter", () => {
    const required = PAGES.filter((view) => view.addon.startsWith("view-o"));
    const admin = navModel({ scope: "admin", pages: required, deviceCount: 0, updateCount: 0 });
    expect(paths(admin.mobile)).toEqual(["/overview", "/devices", "/history", "/more"]);
    const read = navModel({ scope: "read", pages: [], deviceCount: 0, updateCount: 0 });
    expect(paths(read.mobile)).toEqual(["/overview", "/history", "/more"]);
  });

  it("übersetzt alte Icon-Namen und setzt ein Symbol für Seiten ohne Icon", () => {
    const pages = [page("view-site", { icon: "tree" }), page("x", {}), page("y", { icon: "star" })];
    const model = navModel({ scope: "read", pages, deviceCount: 0, updateCount: 0 });
    expect(model.run.slice(2).map((item) => item.icon)).toEqual(["layers", "tiles", "star"]);
    expect(model.run.map((item) => item.label).slice(0, 3)).toEqual([
      "shell.nav.overview",
      "shell.nav.history",
      "view-site.title",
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
