import { describe, expect, it } from "vitest";
import { resolveRoute } from "../src/routes.js";

describe("resolveRoute", () => {
  it.each([
    ["/login", { kind: "login" }],
    ["/overview", { kind: "overview" }],
    ["/history", { kind: "history" }],
    ["/devices", { kind: "devices" }],
    ["/more", { kind: "more" }],
    ["/settings", { kind: "settings", decisions: false }],
    ["/settings/decisions", { kind: "settings", decisions: true }],
    ["/users", { kind: "users" }],
    ["/account", { kind: "account" }],
  ])("kennt die feste Route %s", (path, route) => {
    expect(resolveRoute(path)).toEqual(route);
  });

  it("führt die Reiter der Seite Addons und die Seite je Addon", () => {
    expect(resolveRoute("/addons")).toEqual({ kind: "addons", tab: "installed" });
    for (const tab of ["marketplace", "strategies", "catalogs"])
      expect(resolveRoute(`/addons/${tab}`)).toEqual({ kind: "addons", tab });
    expect(resolveRoute("/addons/shelly")).toEqual({ kind: "addon", id: "shelly" });
    expect(resolveRoute("/addons/installed")).toEqual({ kind: "addon", id: "installed" });
  });

  it("öffnet Seiten anderer Addons unter /a/<addon>/<pfad>", () => {
    expect(resolveRoute("/a/view-site")).toEqual({
      kind: "addon-page",
      addon: "view-site",
      path: "",
    });
    expect(resolveRoute("/a/strategy-plan/detail")).toEqual({
      kind: "addon-page",
      addon: "strategy-plan",
      path: "detail",
    });
  });

  it("leitet Pflicht-Addons unter /a/ und Unbekanntes auf die Übersicht", () => {
    const home = { kind: "redirect", to: "/overview" };
    for (const path of [
      "/a/view-overview",
      "/a/view-history/x",
      "/",
      "",
      "/settings/devices",
      "/settings/security",
      "/settings/control",
      "/settings/system",
      "/settings/control/decisions",
      "/settings/addons",
      "/settings/marketplace",
      "/settings/unknown",
      "/addons/Bad",
      "/addons/shelly/x",
      "/devices/x",
      "/a/Bad",
    ])
      expect(resolveRoute(path), path).toEqual(home);
    expect(resolveRoute("/a/view-site", ["view-site"])).toEqual(home);
  });
});
