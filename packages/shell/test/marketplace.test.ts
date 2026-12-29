// Reiter „Marketplace“: Kataloge beim Öffnen neu laden, Installation über Plan und Dialog
import type { PlanStep } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonsMarketplace } from "../src/pages/addons/marketplace.js";
import { t } from "../src/store.js";
import { marketplaceEntry } from "./addon-fixtures.js";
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
  mount,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/addons/marketplace.js");

const REFRESH = "/api/v1/catalogs/refresh";
const INSTALL = "/api/v1/marketplace/install";
const step = {
  ...{ id: "demo", version: "1.0.0", previousVersion: null, action: "install" },
  ...{ channel: "stable", catalog: "voltgate", tier: "official", permissions: {} },
  requiredBy: null,
} as PlanStep;
const planned = {
  ...{ method: "POST", path: "/api/v1/marketplace/plan" },
  body: { id: "demo", channel: "stable" },
};

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    [`POST ${REFRESH}`]: {
      catalogs: [{ id: "voltgate", tier: "official", state: "ok", entries: 1 }],
    },
    "GET /api/v1/marketplace": { entries: [marketplaceEntry("demo")] },
    "GET /api/v1/marketplace/device-types": { types: [], errors: [] },
    "GET /api/v1/device-types": { types: [] },
    "GET /api/v1/settings/system": {},
    "POST /api/v1/marketplace/plan": { steps: [step] },
    [`POST ${INSTALL}`]: { installed: [] },
  });
});
afterEach(() => core.restore());

const open = () => mount<AddonsMarketplace>("voltgate-addons-marketplace");
const install = (page: AddonsMarketplace) =>
  click(button(find(page, "[data-entry=demo]"), t("shell.marketplace.install")));

describe("voltgate-addons-marketplace", () => {
  it("lädt beim Öffnen die Kataloge neu und zeigt Einträge und Stand", async () => {
    const page = await open();
    expect(core.writes()).toEqual([{ method: "POST", path: REFRESH }]);
    expect(findAll(page, "[data-entry]")).toHaveLength(1);
    expect(find(page, "[data-testid=sources]").textContent).toContain("voltgate");
  });

  it("zeigt einen Fehler beim Laden der Kataloge", async () => {
    core.answer(`POST ${REFRESH}`, new ApiFailure(502, "download-failed"));
    expect(alertText(await open())).toBe(coreError("download-failed"));
  });

  it("installiert nach der Bestätigung und meldet es der Seite", async () => {
    const page = await open();
    const reload = vi.fn();
    page.addEventListener("voltgate-addons-reload", reload);
    core.clear();
    await install(page);
    await answerDialog(page, true);
    expect(core.writes()).toEqual([
      planned,
      { method: "POST", path: INSTALL, body: { id: "demo", channel: "stable", confirm: true } },
    ]);
    expect(find(page, "[role=status]").textContent).toBe(
      t("shell.marketplace.done", { name: "demo (de)" }),
    );
    expect(reload).toHaveBeenCalledOnce();
  });

  it("installiert bei Abbruch nichts und gibt die Knöpfe frei", async () => {
    const page = await open();
    core.clear();
    await install(page);
    await answerDialog(page, false);
    expect(core.writes()).toEqual([planned]);
    expect(page.busy).toBe(false);
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `POST ${INSTALL}`, { installed: [] });
    const page = await open();
    core.clear();
    const entry = find(page, "[data-entry=demo]");
    await twice(() => button(entry, t("shell.marketplace.install")).click());
    expect(core.writes()).toEqual([planned]);
    await answerDialog(page, true);
    await install(page);
    expect(core.writes().map((call) => call.path)).toEqual([planned.path, INSTALL]);
    await release();
    expect(page.busy).toBe(false);
  });

  it("zeigt den Grund einer gescheiterten Installation", async () => {
    core.answer(`POST ${INSTALL}`, new ApiFailure(502, "checksum-mismatch"));
    const page = await open();
    await install(page);
    await answerDialog(page, true);
    expect(alertText(page)).toBe(coreError("checksum-mismatch"));
    expect(page.busy).toBe(false);
  });
});
