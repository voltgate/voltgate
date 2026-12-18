import { afterEach, describe, expect, it } from "vitest";
import "../src/pages/house/location-map.js";
import type { LocationMap, PinDetail } from "../src/pages/house/location-map.js";

const FREIBURG = { lat: 47.98731, lon: 7.88294 };

async function mount(props: Partial<LocationMap> = {}): Promise<LocationMap> {
  const map = document.createElement("voltgate-location-map") as LocationMap;
  Object.assign(map, { tileUrl: "https://tiles.test/{z}/{x}/{y}.png", ...props });
  document.body.append(map);
  await map.updateComplete;
  return map;
}

const query = <T extends Element>(map: LocationMap, selector: string) =>
  map.shadowRoot!.querySelector<T>(selector)!;

afterEach(() => document.body.replaceChildren());

describe("voltgate-location-map", () => {
  it("Kacheln mit referrerpolicy origin aus der Vorlage, Attribution sichtbar", async () => {
    const map = await mount(FREIBURG);
    const tiles = [...map.shadowRoot!.querySelectorAll("img.tile")];
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      expect(tile.getAttribute("referrerpolicy")).toBe("origin");
      expect(tile.getAttribute("src")).toMatch(/^https:\/\/tiles\.test\/16\/\d+\/\d+\.png$/);
    }
    const attribution = query<HTMLAnchorElement>(map, ".attribution");
    expect(attribution.href).toBe("https://www.openstreetmap.org/copyright");
  });

  it("ohne Standort Deutschland mit Zoom 5 und ohne Pin", async () => {
    const map = await mount();
    expect(map.zoom).toBe(5);
    expect(map.shadowRoot!.querySelector("[data-pin]")).toBeNull();
  });

  it("+/− ändern den Zoom in den Grenzen 3–18", async () => {
    const map = await mount(FREIBURG);
    query<HTMLButtonElement>(map, '[data-zoom="out"]').click();
    expect(map.zoom).toBe(15);
    for (let i = 0; i < 5; i++) query<HTMLButtonElement>(map, '[data-zoom="in"]').click();
    expect(map.zoom).toBe(18);
  });

  it("Pfeiltaste verschiebt den Pin und meldet voltgate-pin", async () => {
    const map = await mount(FREIBURG);
    const pins: PinDetail[] = [];
    map.addEventListener("voltgate-pin", (e) => pins.push((e as CustomEvent<PinDetail>).detail));
    const pin = query<HTMLButtonElement>(map, "[data-pin]");
    pin.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    pin.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
    expect(pins).toHaveLength(2);
    expect(pins[0].lon).toBeGreaterThan(FREIBURG.lon);
    expect(pins[0].lat).toBeCloseTo(FREIBURG.lat, 6);
    expect(pins[1].lat).toBeGreaterThan(FREIBURG.lat);
    await map.updateComplete;
    // Der eigene Pin verschiebt die Karte nicht
    expect(map.center).toEqual(FREIBURG);
  });

  it("ein neuer Standort von außen zentriert die Karte", async () => {
    const map = await mount(FREIBURG);
    Object.assign(map, { lat: 52.52, lon: 13.405 });
    await map.updateComplete;
    expect(map.center).toEqual({ lat: 52.52, lon: 13.405 });
  });

  it("schlagen alle Kacheln fehl, erscheint der Hinweis", async () => {
    const map = await mount(FREIBURG);
    for (const tile of map.shadowRoot!.querySelectorAll("img.tile")) {
      tile.dispatchEvent(new Event("error"));
    }
    await map.updateComplete;
    expect(query(map, ".unavailable").textContent).toContain("Map not reachable");
  });
});
