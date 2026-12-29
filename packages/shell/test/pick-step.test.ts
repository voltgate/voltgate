// Schritt 1 von „Gerät hinzufügen“: Funde, Vorschläge und Angebote aus dem Marketplace
import type { DiscoveryList, MarketplaceDeviceType, PlanStep } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PickStep } from "../src/pages/devices/pick-step.js";
import { t } from "../src/store.js";
import { addonInfo } from "./addon-fixtures.js";
import { deviceType } from "./device-fixtures.js";
import { discoveryList, foundEntry, SERVICE, suggestion } from "./discovery-fixtures.js";
import {
  alertText,
  answerDialog,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  hold,
  idle,
  mount,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/pick-step.js");

const SCAN = "/api/v1/discovery/scan";
const PLAN = "/api/v1/marketplace/plan";
const INSTALL = "/api/v1/marketplace/install";
const ENABLED = "/api/v1/addons/shelly/enabled";
const scanned = { method: "POST", path: SCAN };
const step: PlanStep = {
  ...{ id: "shelly", version: "1.0.0", previousVersion: null, action: "install" },
  ...{ channel: "stable", catalog: "voltgate", tier: "official", permissions: {} },
  requiredBy: null,
};
const offer: MarketplaceDeviceType = {
  ...{ addon: "shelly", type: "plug", name: "shelly.type.plug", provides: [] },
  ...{ catalog: "voltgate", tier: "official", channel: "stable", version: "1.0.0" },
  texts: { de: { name: "Shelly", description: "Steckdosen" } },
};
/** Fund desselben Dienstes, den der Vorschlag nannte */
const recognized = foundEntry("shelly:1", { service: SERVICE });
const picked = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [`POST ${PLAN}`]: { steps: [step] }, [`POST ${INSTALL}`]: { installed: [] } });
  picked.mockClear();
});
afterEach(() => core.restore());

async function open(list: DiscoveryList, props: Partial<PickStep> = {}): Promise<PickStep> {
  const page = await mount<PickStep>("voltgate-add-pick", {
    ...{ types: [deviceType("plug")], addons: [addonInfo("shelly")] },
    ...props,
  });
  page.addEventListener("voltgate-pick", (event) => picked((event as CustomEvent).detail));
  core.emit("discovery", list);
  await idle();
  return page;
}
const text = (key: string) => t(`shell.discovery.${key}`);
const scan = (page: PickStep) => click(button(page, text("scan")));

describe("voltgate-add-pick: Gefunden im Netzwerk", () => {
  it("sucht und zeigt die Funde", async () => {
    core.answer(`POST ${SCAN}`, discoveryList([foundEntry("shelly:1")]));
    const page = await open(discoveryList());
    await scan(page);
    expect(core.writes()).toEqual([scanned]);
    expect(findAll(page, "[data-entry]").map((each) => each.dataset.entry)).toEqual(["shelly:1"]);
    expect(button(page, text("scan")).hasAttribute("busy")).toBe(false);
  });

  it("zeigt einen Fehler der Suche und lässt noch einmal suchen", async () => {
    core.answer(`POST ${SCAN}`, new ApiFailure(500, "internal"));
    const page = await open(discoveryList());
    await scan(page);
    expect(alertText(page)).toBe(coreError("internal"));
    expect(button(page, text("scan")).hasAttribute("disabled")).toBe(false);
  });

  it("ignoriert einen Fund", async () => {
    const path = `/api/v1/discovery/${encodeURIComponent("shelly:1")}/ignore`;
    core.answer(`POST ${path}`, discoveryList());
    const page = await open(discoveryList([foundEntry("shelly:1")]));
    await click(button(page, text("ignore")));
    expect(core.writes()).toEqual([{ method: "POST", path }]);
    expect(findAll(page, "[data-entry]")).toEqual([]);
  });
});

describe("voltgate-add-pick: während einer Suche", () => {
  it("startet keine zweite, „Ignorieren“ geht trotzdem", async () => {
    const ignore = `/api/v1/discovery/${encodeURIComponent("shelly:1")}/ignore`;
    core.answer(`POST ${ignore}`, discoveryList());
    const release = hold(core, `POST ${SCAN}`, discoveryList());
    const page = await open(discoveryList([foundEntry("shelly:1")]));
    await twice(() => button(page, text("scan")).click());
    expect(core.writes()).toEqual([scanned]);
    await click(button(page, text("ignore")));
    expect(core.writes()).toEqual([scanned, { method: "POST", path: ignore }]);
    expect(findAll(page, "[data-entry]")).toEqual([]);
    expect(button(page, text("scan")).hasAttribute("busy")).toBe(true);
    await release();
    expect(button(page, text("scan")).hasAttribute("busy")).toBe(false);
  });
});

describe("voltgate-add-pick: Vorschlag „Addon installieren“", () => {
  const start = async () => {
    const page = await open(discoveryList([], [suggestion("install")]));
    await click(button(page, text("suggestion.install")));
    return page;
  };

  it("installiert nach der Bestätigung, sucht neu und übernimmt den Fund", async () => {
    core.answer(`POST ${SCAN}`, discoveryList([foundEntry("shelly:0"), recognized]));
    const page = await start();
    await answerDialog(page, true);
    const body = { id: "shelly", channel: "stable" };
    expect(core.writes()).toEqual([
      { method: "POST", path: PLAN, body },
      { method: "POST", path: INSTALL, body: { ...body, confirm: true } },
      scanned,
    ]);
    expect(picked).toHaveBeenCalledExactlyOnceWith({
      ...{ addon: "shelly", type: "plug", entry: recognized, reload: true },
    });
  });

  it("sendet bei Abbruch nach dem Plan nichts mehr", async () => {
    const page = await start();
    await answerDialog(page, false);
    expect(core.writes().map((call) => call.path)).toEqual([PLAN]);
    expect(picked).not.toHaveBeenCalled();
  });

  it("sagt, wenn das Addon das Gerät nicht erkennt", async () => {
    core.answer(`POST ${SCAN}`, discoveryList());
    const page = await start();
    await answerDialog(page, true);
    expect(find(page, "[data-testid=notice]").textContent).toBe(
      t("shell.discovery.notRecognized", { name: "Shelly" }),
    );
    expect(picked).not.toHaveBeenCalled();
  });

  it("zeigt einen Fehler der Installation", async () => {
    core.answer(`POST ${INSTALL}`, new ApiFailure(502, "download-failed"));
    const page = await start();
    await answerDialog(page, true);
    expect(alertText(page)).toBe(coreError("download-failed"));
    expect(core.writes().map((call) => call.path)).not.toContain(SCAN);
  });
});

describe("voltgate-add-pick: Vorschlag „Addon aktivieren“", () => {
  const start = async (confirmRequired: boolean) => {
    core.answer("GET /api/v1/addons/shelly", addonInfo("shelly", { confirmRequired }));
    core.answer(`PUT ${ENABLED}`, addonInfo("shelly"));
    core.answer(`POST ${SCAN}`, discoveryList([recognized]));
    const page = await open(discoveryList([], [suggestion("enable")]));
    await click(button(page, text("suggestion.enable")));
    return page;
  };

  it("aktiviert ohne Rückfrage, wenn nichts zu bestätigen ist", async () => {
    await start(false);
    expect(core.writes()).toEqual([
      { method: "PUT", path: ENABLED, body: { enabled: true } },
      scanned,
    ]);
    expect(picked).toHaveBeenCalledOnce();
  });

  it("sendet bei Abbruch der Bestätigung nichts", async () => {
    const page = await start(true);
    await answerDialog(page, false);
    expect(core.writes()).toEqual([]);
    expect(picked).not.toHaveBeenCalled();
  });
});

describe("voltgate-add-pick: Marketplace", () => {
  const start = async () => {
    const page = await open(discoveryList(), { offers: [offer] });
    await click(button(find(page, "voltgate-device-offer"), t("shell.devices.offer.install")));
    return page;
  };

  it("installiert das Addon und macht mit seinem Gerätetyp weiter", async () => {
    const page = await start();
    await answerDialog(page, true);
    expect(core.writes().map((call) => call.path)).toEqual([PLAN, INSTALL]);
    expect(picked).toHaveBeenCalledExactlyOnceWith({
      ...{ addon: "shelly", type: "plug", entry: undefined, reload: true },
    });
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `POST ${INSTALL}`, { installed: [] });
    const page = await open(discoveryList(), { offers: [offer] });
    const install = button(find(page, "voltgate-device-offer"), t("shell.devices.offer.install"));
    await twice(() => install.click());
    await answerDialog(page, true);
    await click(install);
    expect(core.writes().map((call) => call.path)).toEqual([PLAN, INSTALL]);
    await release();
    expect(picked).toHaveBeenCalledOnce();
  });

  it("installiert bei Abbruch nichts", async () => {
    const page = await start();
    await answerDialog(page, false);
    expect(core.writes().map((call) => call.path)).toEqual([PLAN]);
    expect(picked).not.toHaveBeenCalled();
  });
});
