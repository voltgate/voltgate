// Banner „neue Geräte im Netzwerk“ über der Geräteliste
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DiscoveryBanner } from "../src/pages/devices/discovery-banner.js";
import { t } from "../src/store.js";
import { discoveryList, foundEntry } from "./discovery-fixtures.js";
import {
  alertText,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  idle,
  mount,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/discovery-banner.js");

const first = foundEntry("shelly:1");
const second = foundEntry("shelly:2");
const ignore = (id: string) => `/api/v1/discovery/${encodeURIComponent(id)}/ignore`;

let core: FakeCore;
beforeEach(() => (core = fakeCore()));
afterEach(() => core.restore());

async function open(): Promise<DiscoveryBanner> {
  const banner = await mount<DiscoveryBanner>("voltgate-discovery-banner");
  core.emit("discovery", discoveryList([first, second]));
  await idle();
  return banner;
}
const shown = (banner: DiscoveryBanner) => findAll(banner, "[data-testid=discovery-banner]");
const ignoreAll = (banner: DiscoveryBanner) =>
  click(button(banner, t("shell.devices.banner.ignore")));

describe("voltgate-discovery-banner", () => {
  it("ignoriert alle gezeigten Funde und verschwindet", async () => {
    core.answer(`POST ${ignore("shelly:1")}`, discoveryList([second]));
    core.answer(`POST ${ignore("shelly:2")}`, discoveryList());
    const banner = await open();
    expect(shown(banner)[0].textContent).toContain("Plug shelly:1 (192.0.2.10)");
    await ignoreAll(banner);
    expect(core.writes()).toEqual([
      { method: "POST", path: ignore("shelly:1") },
      { method: "POST", path: ignore("shelly:2") },
    ]);
    expect(shown(banner)).toEqual([]);
  });

  it("zeigt nach einem Fehler, was noch übrig ist", async () => {
    core.answer(`POST ${ignore("shelly:1")}`, discoveryList([second]));
    core.answer(`POST ${ignore("shelly:2")}`, new ApiFailure(404, "discovery-not-found"));
    const banner = await open();
    await ignoreAll(banner);
    expect(alertText(banner)).toBe(coreError("discovery-not-found"));
    const text = find(banner, "[data-testid=discovery-banner]").textContent;
    expect(text).toContain("Plug shelly:2");
    expect(text).not.toContain("Plug shelly:1");
  });
});
