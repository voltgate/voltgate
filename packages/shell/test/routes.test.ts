import { describe, expect, it } from "vitest";
import { newDevicePath, resolveRoute } from "../src/routes.js";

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
    ["/users/12", { kind: "user", id: 12 }],
    ["/users/0", { kind: "redirect", to: "/overview" }],
    ["/users/abc", { kind: "redirect", to: "/overview" }],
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

  it("führt die Reiter der Seite Haus; ohne Reiter zum Standort", () => {
    expect(resolveRoute("/house")).toEqual({ kind: "redirect", to: "/house/location" });
    expect(resolveRoute("/house/location")).toEqual({ kind: "house", tab: "location" });
    expect(resolveRoute("/house/rooms")).toEqual({ kind: "house", tab: "rooms" });
    expect(resolveRoute("/house/keller")).toEqual({ kind: "redirect", to: "/overview" });
  });

  it("öffnet ein Gerät unter /devices/<id> und den Dialog unter /devices/new", () => {
    expect(resolveRoute("/devices/heizstab")).toEqual({ kind: "device", id: "heizstab" });
    expect(resolveRoute("/devices/3em-1")).toEqual({ kind: "device", id: "3em-1" });
    expect(resolveRoute("/devices/new")).toEqual({ kind: "device-new" });
  });

  it("öffnet „Gerät hinzufügen“ für ein Addon unter /devices/new/<addon>", () => {
    expect(resolveRoute("/devices/new/open-meteo")).toEqual({
      kind: "device-new",
      addon: "open-meteo",
    });
    expect(newDevicePath("open-meteo")).toBe("/devices/new/open-meteo");
    expect(newDevicePath()).toBe("/devices/new");
    // ungültige Addon-ID: kein Gerät und kein Dialog
    expect(resolveRoute("/devices/new/Open_Meteo").kind).toBe("redirect");
  });

  it("öffnet Seiten anderer Addons unter /a/<addon>/<pfad>", () => {
    expect(resolveRoute("/a/solar-page")).toEqual({
      kind: "addon-page",
      addon: "solar-page",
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
      "/devices/X",
      "/devices/a/b",
      "/devices/",
      "/a/Bad",
    ])
      expect(resolveRoute(path), path).toEqual(home);
    expect(resolveRoute("/a/solar-page", ["solar-page"])).toEqual(home);
  });
});
