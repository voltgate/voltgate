// Haus › Standort: Adresssuche über den Core und Speichern der Systemeinstellungen
import type { GeocodeHit, LocationServices, SystemSettings } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LocationSearch } from "../src/pages/house/location-search.js";
import type { HouseLocation } from "../src/pages/house/location.js";
import { store, t } from "../src/store.js";
import {
  alertText,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  fill,
  find,
  findAll,
  hold,
  idle,
  mount,
  signIn,
  systemInfo,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/house/location.js");

const GEOCODE = "/api/v1/house/geocode";
const SYSTEM = "/api/v1/settings/system";
const SEARCH = "shell.house.location.search";
const hit = (label: string, more: Partial<GeocodeHit> = {}): GeocodeHit => ({
  ...{ label, lat: 48.2081743, lon: 16.3738189, countryCode: "at" },
  ...more,
});
const VIENNA = hit("Lindenweg 1, 1010 Wien");

let core: FakeCore;
beforeEach(() => (core = fakeCore({ [`POST ${GEOCODE}`]: { results: [VIENNA] } })));
afterEach(() => core.restore());

const query = (search: LocationSearch, text: string) =>
  fill(find<HTMLInputElement>(search, "voltgate-search", "input"), text);
const press = async (search: LocationSearch, key: string) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, composed: true });
  find(search, "voltgate-search", "input").dispatchEvent(event);
  await idle();
};

describe("voltgate-location-search", () => {
  const placed = vi.fn();
  const open = async (enabled = true) => {
    const search = await mount<LocationSearch>("voltgate-location-search", { enabled });
    search.addEventListener("voltgate-place", (event) => placed((event as CustomEvent).detail));
    return search;
  };
  beforeEach(() => placed.mockClear());

  it("sucht erst mit „Suchen“ und übernimmt den gewählten Treffer", async () => {
    const search = await open();
    await query(search, " Lindenweg ");
    expect(core.calls).toEqual([]);
    await click(button(search, t(SEARCH)));
    expect(core.writes()).toEqual([{ method: "POST", path: GEOCODE, body: { q: "Lindenweg" } }]);
    await click(find(search, "[role=option]"));
    expect(placed).toHaveBeenCalledExactlyOnceWith(VIENNA);
    expect(findAll(search, "[role=option]")).toEqual([]);
  });

  it("Enter sucht, Pfeil und Enter wählen den Treffer", async () => {
    const second = hit("Lindenweg 2, 1010 Wien");
    core.answer(`POST ${GEOCODE}`, { results: [VIENNA, second] });
    const search = await open();
    await query(search, "Lindenweg");
    for (const key of ["Enter", "ArrowDown", "Enter"]) await press(search, key);
    expect(core.writes()).toHaveLength(1);
    expect(placed).toHaveBeenCalledExactlyOnceWith(second);
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `POST ${GEOCODE}`, { results: [VIENNA] });
    const search = await open();
    await query(search, "Lindenweg");
    await twice(() => button(search, t(SEARCH)).click());
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(findAll(search, "[role=option]")).toHaveLength(1);
  });

  it("sucht nicht unter drei Zeichen und nicht ohne eingerichtete Suche", async () => {
    const search = await open();
    await query(search, " ab ");
    await click(button(search, t(SEARCH)));
    const off = await open(false);
    await query(off, "Lindenweg");
    await press(off, "Enter");
    expect(findAll(off, "voltgate-button")).toEqual([]);
    expect(core.calls).toEqual([]);
  });

  it("zeigt einen Fehler und lässt noch einmal suchen", async () => {
    core.answer(`POST ${GEOCODE}`, new ApiFailure(502, "geocode-failed"));
    const search = await open();
    await query(search, "Lindenweg");
    await click(button(search, t(SEARCH)));
    expect(alertText(search)).toBe(coreError("geocode-failed"));
    expect(button(search, t(SEARCH)).hasAttribute("disabled")).toBe(false);
  });
});

describe("voltgate-house-location", () => {
  const SETTINGS: SystemSettings = {
    ...{ timezone: "Europe/Berlin", historyFlushInterval: 300, retention1m: 30 },
  };
  const services = (geocode: boolean): LocationServices => ({ geocode, tileUrl: null });

  beforeEach(() => {
    core.answer(`GET ${SYSTEM}`, SETTINGS);
    core.answer("GET /api/v1/house/location-services", services(true));
    core.answer("GET /api/v1/addons", { addons: [] });
    core.answer("GET /api/v1/device-types", { types: [] });
    core.answer("GET /api/v1/marketplace/device-types", { types: [], errors: [] });
    core.answer("GET /api/v1/system/info", { ...systemInfo(), houseName: "Zuhause" });
    signIn();
  });

  const open = () => mount<HouseLocation>("voltgate-house-location");
  const save = async (page: HouseLocation) => {
    await page.save();
    await idle();
  };

  it("speichert Namen und Treffer samt Zeitzone, die Shell liest den Namen neu", async () => {
    const page = await open();
    await fill(find(page, "[name=houseName]"), " Zuhause ");
    const search = find<LocationSearch>(page, "voltgate-location-search");
    await query(search, "Lindenweg");
    await click(button(search, t(SEARCH)));
    await click(find(search, "[role=option]"));
    core.clear();
    const body = {
      ...{ houseName: "Zuhause", address: VIENNA.label, timezone: "Europe/Vienna" },
      ...{ latitude: 48.20817, longitude: 16.37382 },
    };
    core.answer(`PUT ${SYSTEM}`, { ...SETTINGS, ...body });
    await save(page);
    expect(core.writes()).toEqual([{ method: "PUT", path: SYSTEM, body }]);
    expect(find(page, "[role=status]").textContent).toBe(t("shell.house.location.saved"));
    expect(store.info?.houseName).toBe("Zuhause");
  });

  it("ohne Suche gelten Breite und Länge von Hand, leere Felder löschen den Wert", async () => {
    core.answer("GET /api/v1/house/location-services", services(false));
    core.answer(`GET ${SYSTEM}`, { ...SETTINGS, houseName: "Alt", latitude: 48, longitude: 8 });
    core.answer(`PUT ${SYSTEM}`, SETTINGS);
    const page = await open();
    await fill(find(page, "[name=houseName]"), "");
    await fill(find(page, "[name=latitude]"), "47.5");
    await save(page);
    expect(core.writes()[0].body).toEqual({
      ...{ houseName: null, address: null, timezone: "Europe/Berlin" },
      ...{ latitude: 47.5, longitude: 8 },
    });
  });

  it("Speichern: zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${SYSTEM}`, SETTINGS);
    const page = await open();
    await twice(() => page.save());
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(page.saved).toBe(true);
  });

  it("zeigt einen Fehler, die Eingaben bleiben", async () => {
    core.answer(`PUT ${SYSTEM}`, new ApiFailure(422, "settings-invalid"));
    const page = await open();
    await fill(find(page, "[name=houseName]"), "Neu");
    await save(page);
    expect(alertText(page)).toBe(coreError("settings-invalid"));
    expect(find<HTMLInputElement>(page, "[name=houseName]").value).toBe("Neu");
    expect(findAll(page, "[role=status]")).toEqual([]);
  });
});
