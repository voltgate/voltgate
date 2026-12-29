// Empfehlung „Passt zu deinem Haus“: vier Abfragen, still bei Fehlern
import type { MarketplaceDeviceType } from "@voltgate/sdk/schema";
import { render } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadRecommendation,
  renderRecommendation,
} from "../src/pages/addons/marketplace-recommend.js";
import { marketplaceEntry } from "./addon-fixtures.js";
import { ApiFailure, type FakeCore, fakeCore } from "./fake-core.js";

const weather = marketplaceEntry("open-meteo", { permissions: { location: "read" } });
const offer = { addon: "open-meteo", provides: ["weather@1"] } as MarketplaceDeviceType;
const location = { latitude: 48.1, longitude: 11.5 };
const QUERIES = {
  entries: "GET /api/v1/marketplace",
  offers: "GET /api/v1/marketplace/device-types",
  types: "GET /api/v1/device-types",
  settings: "GET /api/v1/settings/system",
};

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    [QUERIES.entries]: { entries: [weather] },
    [QUERIES.offers]: { types: [offer], errors: [] },
    [QUERIES.types]: { types: [] },
    [QUERIES.settings]: location,
  });
});
afterEach(() => core.restore());

describe("loadRecommendation", () => {
  it("empfiehlt mit Standort ein Addon für eine fehlende Fähigkeit", async () => {
    expect((await loadRecommendation())?.id).toBe("open-meteo");
    expect(core.calls.map((call) => call.path)).toContain("/api/v1/marketplace?channel=stable");
  });

  it("empfiehlt ohne Standort nichts", async () => {
    core.answer(QUERIES.settings, { latitude: 48.1 });
    expect(await loadRecommendation()).toBeNull();
  });

  it.each(Object.values(QUERIES))("ist bei einem Fehler still: %s", async (query) => {
    core.answer(query, new ApiFailure(500, "internal"));
    expect(await loadRecommendation()).toBeNull();
  });
});

describe("renderRecommendation", () => {
  function banner(busy: boolean, open = vi.fn()): Element {
    const box = document.createElement("div");
    render(renderRecommendation(weather, busy, open), box);
    return box.querySelector("[data-testid=recommendation]")!;
  }

  it("nennt das Addon; „Ansehen“ öffnet es", () => {
    const open = vi.fn();
    const shown = banner(false, open);
    expect(shown.textContent).toContain("open-meteo (de)");
    expect(shown.textContent).toContain("Beschreibung open-meteo");
    shown.querySelector<HTMLElement>("voltgate-button")!.click();
    expect(open).toHaveBeenCalledExactlyOnceWith(weather);
  });

  it("sperrt den Knopf während einer Installation", () => {
    expect(banner(true).querySelector("voltgate-button")!.hasAttribute("disabled")).toBe(true);
  });
});
