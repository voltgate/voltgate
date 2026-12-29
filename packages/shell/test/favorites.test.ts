// Favoriten der Sitzung: laden, setzen, löschen und Änderungen auf einer anderen Seite
import { html, LitElement } from "lit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FavoritesController } from "../src/pages/devices/favorites.js";
import {
  ApiFailure,
  coreError,
  fakeCore,
  type FakeCore,
  idle,
  mount,
  signIn,
} from "./fake-core.js";

const FAVORITES = "/api/v1/favorites";

class Host extends LitElement {
  error = "";
  readonly favorites = new FavoritesController(this);
  override render() {
    return html``;
  }
}
customElements.define("test-favorites-host", Host);

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [`GET ${FAVORITES}`]: { assets: ["boiler"] } });
  signIn();
});
afterEach(() => core.restore());

const open = () => mount<Host>("test-favorites-host");

describe("FavoritesController", () => {
  it("lädt die Favoriten der Sitzung", async () => {
    const { favorites } = await open();
    expect(favorites.enabled).toBe(true);
    expect(favorites.has("boiler")).toBe(true);
    expect(favorites.has("heater")).toBe(false);
  });

  it("fragt ohne Sitzung nichts ab", async () => {
    signIn(null);
    const { favorites } = await open();
    expect(favorites.enabled).toBe(false);
    expect(core.calls).toEqual([]);
  });

  it("setzt mit PUT, löscht mit DELETE und übernimmt den Stand des Cores", async () => {
    core.answer(`PUT ${FAVORITES}/heater`, { assets: ["boiler", "heater"] });
    core.answer(`DELETE ${FAVORITES}/boiler`, { assets: ["heater"] });
    const { favorites } = await open();
    await favorites.toggle("heater", true);
    expect(favorites.has("heater")).toBe(true);
    await favorites.toggle("boiler", false);
    expect(favorites.has("boiler")).toBe(false);
    expect(core.writes()).toEqual([
      { method: "PUT", path: `${FAVORITES}/heater` },
      { method: "DELETE", path: `${FAVORITES}/boiler` },
    ]);
  });

  it("lädt beim zweiten Ereignis neu, das erste ist der Snapshot", async () => {
    const { favorites } = await open();
    core.clear();
    core.answer(`GET ${FAVORITES}`, { assets: ["heater"] });
    core.emit("favorites", { user: 1 });
    await idle();
    expect(core.calls).toEqual([]);
    core.emit("favorites", { user: 1 });
    await idle();
    expect(core.calls).toEqual([{ method: "GET", path: FAVORITES }]);
    expect(favorites.has("heater")).toBe(true);
  });

  it("ein Fehler steht im Host, die Favoriten bleiben", async () => {
    core.answer(`DELETE ${FAVORITES}/boiler`, new ApiFailure(404, "asset-not-found"));
    const host = await open();
    await host.favorites.toggle("boiler", false);
    expect(host.error).toBe(coreError("asset-not-found"));
    expect(host.favorites.has("boiler")).toBe(true);
  });
});
