import type { AddonInfo, AddonTier, MarketplaceEntry } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  categoryIcon,
  checkResult,
  categoryOf,
  deviceCounts,
  groupAddons,
  originOf,
  recommendations,
  updatesOf,
  updateView,
  withLiveStatus,
} from "../src/pages/addons/addon-model.js";

type AddonSource = AddonInfo["source"];

const addon = (id: string, categories: AddonInfo["categories"], update: string | null = null) =>
  ({ id, categories, update }) as AddonInfo;

describe("Modell der Seite Addons", () => {
  it("gruppiert in fester Reihenfolge und lässt leere Gruppen weg", () => {
    const groups = groupAddons([
      addon("solar-page", ["view"]),
      addon("shelly", ["device"]),
      addon("tariff", ["function"]),
      addon("tibber", ["device", "function"]),
    ]);
    expect(groups.map((g) => [g.category, g.addons.map((a) => a.id)])).toEqual([
      ["device", ["shelly", "tibber"]],
      ["function", ["tariff"]],
      ["view", ["solar-page"]],
    ]);
    expect(categoryOf(["locale", "view"])).toBe("view");
    expect(categoryOf([])).toBe("function");
  });

  it("legt den Status aus WS über eine spätere REST-Antwort", () => {
    const idle = { error: null, restarts: 0, nextRetryAt: null };
    const starting = { ...addon("hello", ["device"]), enabled: true };
    const response = [{ ...starting, status: { state: "starting", ...idle } }] as AddonInfo[];
    const other = { ...addon("other", ["view"]), enabled: false } as AddonInfo;
    const running = { id: "hello", enabled: true, status: { state: "running" as const, ...idle } };
    const merged = withLiveStatus([...response, other], new Map([["hello", running]]));
    expect(merged.map((each) => [each.id, each.enabled, each.status?.state])).toEqual([
      ["hello", true, "running"],
      ["other", false, undefined],
    ]);
    expect(withLiveStatus(response, new Map())).toEqual(response);
  });

  it("zeigt das Update der Seite: läuft, fertig, abgelöst vom nächsten Update", () => {
    const old = addon("demo", ["device"], "1.1.0");
    const running = { id: "demo", version: "1.1.0", done: false };
    const done = { ...running, done: true };
    expect(updateView(old, null)).toEqual({ offered: "1.1.0", note: null });
    expect(updateView(old, running)).toEqual({ offered: "1.1.0", note: running });
    // Liste noch nicht neu geladen: kein Knopf mehr für die eben installierte Version
    expect(updateView(old, done)).toEqual({ offered: null, note: done });
    expect(updateView(addon("demo", ["device"]), done)).toEqual({ offered: null, note: done });
    const beta = addon("demo", ["device"], "1.2.0-beta.1");
    expect(updateView(beta, done)).toEqual({ offered: "1.2.0-beta.1", note: null });
    expect(updateView(addon("other", ["device"]), done).note).toBeNull();
  });

  it("wählt das Icon nach der ersten Kategorie", () => {
    expect(categoryIcon(["device"])).toBe("plug");
    expect(categoryIcon(["function"])).toBe("sparkle");
    expect(categoryIcon(["view"])).toBe("tiles");
    expect(categoryIcon(["locale"])).toBe("globe");
  });

  it("leitet die Herkunft aus Quelle und Stufe ab", () => {
    const tiers: AddonTier[] = ["official", "community", "third-party", "local"];
    const sources: AddonSource[] = ["bundled", "upload", "folder", "catalog"];
    const table = sources.flatMap((source) =>
      tiers.map((tier) => `${source}/${tier} → ${originOf({ source, tier }).origin}`),
    );
    expect(table).toEqual([
      "bundled/official → bundled",
      "bundled/community → bundled",
      "bundled/third-party → bundled",
      "bundled/local → bundled",
      "upload/official → local",
      "upload/community → local",
      "upload/third-party → local",
      "upload/local → local",
      "folder/official → local",
      "folder/community → local",
      "folder/third-party → local",
      "folder/local → local",
      "catalog/official → official",
      "catalog/community → community",
      "catalog/third-party → third-party",
      "catalog/local → local",
    ]);
    expect(originOf({ source: "catalog", tier: "official" }).variant).toBe("info");
    expect(originOf({ source: "catalog", tier: "third-party" }).variant).toBe("danger");
    expect(originOf({ source: "upload", tier: "local" }).variant).toBe("warning");
    expect(originOf({ source: "bundled", tier: "official" }).variant).toBe("neutral");
  });

  it("zählt Geräte je Addon und findet Updates", () => {
    const counts = deviceCounts([{ addon: "shelly" }, { addon: "shelly" }, { addon: "tapo" }]);
    expect([...counts]).toEqual([
      ["shelly", 2],
      ["tapo", 1],
    ]);
    const updates = updatesOf([addon("a", ["device"], "1.1.0"), addon("b", ["device"])]);
    expect(updates.map((a) => a.id)).toEqual(["a"]);
  });

  it("„Nach Updates suchen“: Updates, aktuell oder ungeprüft bei nicht erreichbarem Katalog", () => {
    const ok = { state: "ok" as const };
    const failed = { state: "error" as const };
    const current = [addon("a", ["device"])];
    expect(checkResult([...current, addon("b", ["device"], "2.0.0")], [failed])).toBe("updates");
    expect(checkResult(current, [ok, { state: "unknown" }])).toBe("up-to-date");
    expect(checkResult(current, [ok, failed])).toBe("unchecked");
  });
});

describe("Empfehlung „Passt zu deinem Haus“", () => {
  const entry = (id: string, change: Partial<MarketplaceEntry> = {}) =>
    ({
      id,
      catalog: "voltgate",
      status: "available",
      permissions: { location: "read" },
      ...change,
    }) as MarketplaceEntry;
  const offer = (addon: string, provides: string[]) => ({ addon, provides });
  const offers = [
    offer("open-meteo", ["weather@1"]),
    offer("forecast", ["forecast.pv@1"]),
    offer("tibber", ["tariff.prices@1"]),
  ];
  const ids = (list: MarketplaceEntry[]) => list.map((e) => e.id);

  it("empfiehlt höchstens ein Addon und nur mit Standort", () => {
    const entries = [entry("open-meteo"), entry("forecast")];
    expect(ids(recommendations(entries, offers, [], true))).toEqual(["forecast"]);
    expect(recommendations(entries, offers, [], false)).toEqual([]);
  });

  it("lässt eine schon installierte Capability aus", () => {
    const installed = [{ provides: ["weather@1"] }];
    expect(ids(recommendations([entry("open-meteo")], offers, installed, true))).toEqual([]);
  });

  it("empfiehlt nie einen Tarif", () => {
    expect(recommendations([entry("tibber")], offers, [], true)).toEqual([]);
  });

  it("nimmt den offiziellen Katalog vor einem fremden, dann nach Name", () => {
    const entries = [entry("forecast", { catalog: "community" }), entry("open-meteo")];
    expect(ids(recommendations(entries, offers, [], true))).toEqual(["open-meteo"]);
  });

  it("nur verfügbare Addons mit „Standort lesen“", () => {
    const entries = [
      entry("open-meteo", { status: "installed" }),
      entry("forecast", { permissions: {} }),
    ];
    expect(recommendations(entries, offers, [], true)).toEqual([]);
  });
});
