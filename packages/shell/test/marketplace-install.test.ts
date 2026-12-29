// Installieren, aktivieren, aktualisieren und entfernen: Was der Dialog zeigt und was danach gesendet wird
import type { AddonInfo, PlanStep } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../src/api.js";
import type { ConfirmDialog } from "../src/confirm-dialog.js";
import {
  removeAddon,
  setAddonChannel,
  setAddonEnabled,
  updateAddon,
} from "../src/pages/addons/addon-actions.js";
import { enableAddon, installFromCatalog } from "../src/pages/addons/marketplace-install.js";
import { t } from "../src/store.js";
import { addonInfo } from "./addon-fixtures.js";
import { ApiFailure, fakeCore, find, findAll, idle, mount, type FakeCore } from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/confirm-dialog.js");

const step = (id: string, more: Partial<PlanStep> = {}): PlanStep => ({
  ...{ id, version: "1.2.0", previousVersion: null, action: "install", channel: "stable" },
  ...{ catalog: "voltgate", tier: "official", permissions: {}, requiredBy: null },
  ...more,
});

let core: FakeCore;
let dialog: ConfirmDialog;

beforeEach(async () => {
  core = fakeCore();
  dialog = await mount<ConfirmDialog>("voltgate-confirm-dialog");
});
afterEach(() => core.restore());

const items = (id: string) =>
  findAll(dialog, `[data-testid=${id}] li span`).map((each) =>
    each.textContent.replace(/\s+/g, " ").trim(),
  );
const headings = () => dialog.request?.heading;

/** Beantwortet die Rückfrage und liefert das Ergebnis der Aktion */
async function answer<T>(action: Promise<T>, confirmed: boolean): Promise<T> {
  await idle();
  expect(dialog.open).toBe(true);
  if (confirmed) find(dialog, "[data-testid=confirm]").click();
  else find(dialog, "voltgate-dialog", "button.close").click();
  return action;
}

describe("installFromCatalog", () => {
  const request = { id: "tibber", channel: "beta" as const, name: "Tibber", license: "MIT" };
  const plan = (steps: PlanStep[]) => core.answer("POST /api/v1/marketplace/plan", { steps });
  const body = { id: "tibber", channel: "beta" };
  const planned = { method: "POST", path: "/api/v1/marketplace/plan", body };

  it("zeigt Schritte und jede Berechtigung einmal und installiert nach der Bestätigung", async () => {
    const network = { network: ["api.tibber.com"] };
    plan([
      step("base", { action: "enable", requiredBy: "tibber", permissions: network }),
      step("tibber", { permissions: { ...network, location: "read" } }),
    ]);
    core.answer("POST /api/v1/marketplace/install", { installed: [] });
    const done = installFromCatalog(dialog, request);
    await idle();
    expect(headings()).toBe(t("shell.marketplace.planTitle", { name: "Tibber" }));
    expect(items("plan")).toHaveLength(2);
    expect(items("plan")[0]).toContain(
      t("shell.marketplace.step.requiredBy", { requiredBy: "tibber" }),
    );
    expect(items("permissions")).toEqual([
      t("core.addon.permission.network", { hosts: "api.tibber.com" }),
      t("core.addon.permission.location"),
    ]);
    expect(findAll(dialog, "p.warning")).toEqual([]);
    expect(core.writes()).toEqual([planned]);
    expect(await answer(done, true)).toBe(true);
    const install = { ...planned, path: "/api/v1/marketplace/install" };
    expect(core.writes()).toEqual([planned, { ...install, body: { ...body, confirm: true } }]);
    // Texte des neuen Addons
    expect(core.calls.at(-1)?.path).toContain("/api/v1/i18n/");
  });

  it("warnt, sobald ein Schritt von Dritten kommt", async () => {
    plan([step("dep", { tier: "third-party", requiredBy: "tibber" }), step("tibber")]);
    const done = installFromCatalog(dialog, request);
    await idle();
    expect(find(dialog, "p.warning").textContent).toBe(t("shell.marketplace.thirdParty"));
    await answer(done, false);
  });

  it("ohne Abhängigkeiten und Berechtigungen steht das dabei; Abbruch installiert nicht", async () => {
    plan([step("tibber")]);
    const done = installFromCatalog(dialog, request);
    await idle();
    expect(items("plan")[0]).toContain(t("shell.marketplace.noDependencies"));
    expect(dialog.shadowRoot!.textContent).toContain(t("shell.marketplace.noPermissions"));
    expect(await answer(done, false)).toBe(false);
    expect(core.writes()).toEqual([planned]);
  });

  it("reicht einen Fehler des Plans weiter, ohne zu fragen", async () => {
    core.answer("POST /api/v1/marketplace/plan", new ApiFailure(404, "not-in-catalog"));
    await expect(installFromCatalog(dialog, request)).rejects.toMatchObject({
      code: "not-in-catalog",
    });
    expect(dialog.open).toBe(false);
  });
});

describe("enableAddon", () => {
  const path = "/api/v1/addons/demo/enabled";

  it("aktiviert ohne nötige Bestätigung direkt", async () => {
    core.answer("GET /api/v1/addons/demo", addonInfo("demo", { enabled: false }));
    core.answer(`PUT ${path}`, addonInfo("demo"));
    expect((await enableAddon(dialog, "demo"))?.enabled).toBe(true);
    expect(core.writes()).toEqual([{ method: "PUT", path, body: { enabled: true } }]);
  });

  it("zeigt sonst die Berechtigungen und sendet `confirm: true`; Abbruch liefert null", async () => {
    const permissions = { history: "write" as const };
    const addon = addonInfo("demo", { enabled: false, confirmRequired: true, permissions });
    core.answer("GET /api/v1/addons/demo", addon);
    core.answer(`PUT ${path}`, addonInfo("demo"));
    const cancelled = enableAddon(dialog, "demo");
    await idle();
    expect(items("permissions")).toEqual([t("core.addon.permission.history")]);
    expect(await answer(cancelled, false)).toBeNull();
    expect(core.writes()).toEqual([]);
    expect((await answer(enableAddon(dialog, "demo"), true))?.enabled).toBe(true);
    expect(core.writes()).toEqual([
      { method: "PUT", path, body: { enabled: true, confirm: true } },
    ]);
  });
});

describe("updateAddon", () => {
  const path = "/api/v1/addons/demo/update";
  const demo = addonInfo("demo", { version: "1.0.0", update: "1.1.0" });
  const updated = { installed: [addonInfo("demo", { version: "1.1.0" })] };
  const confirmFirst = () =>
    core.answer(`POST ${path}`, (call) =>
      (call.body as { confirm?: boolean }).confirm
        ? updated
        : new ApiFailure(409, "confirm-required"),
    );

  it("fragt bei `confirm-required` nach und wiederholt mit `confirm: true`", async () => {
    confirmFirst();
    const running: boolean[] = [];
    const done = updateAddon(dialog, demo, (each) => running.push(each));
    await idle();
    // Während der Rückfrage läuft nichts
    expect(running).toEqual([true, false]);
    expect(await answer(done, true)).toBe("1.1.0");
    expect(running).toEqual([true, false, true]);
    expect(core.writes().map((call) => call.body)).toEqual([{}, { confirm: true }]);
  });

  it("Abbruch liefert null und sendet nichts mehr", async () => {
    confirmFirst();
    expect(await answer(updateAddon(dialog, demo), false)).toBeNull();
    expect(core.writes()).toEqual([{ method: "POST", path, body: {} }]);
  });

  it("reicht andere Fehler weiter, ohne zu fragen", async () => {
    core.answer(`POST ${path}`, new ApiFailure(502, "checksum-mismatch"));
    const running: boolean[] = [];
    const error = await updateAddon(dialog, demo, (each) => running.push(each)).catch(
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("checksum-mismatch");
    expect(running).toEqual([true, false]);
    expect(dialog.open).toBe(false);
  });
});

describe("Schalten, Kanal und Entfernen", () => {
  const demo: AddonInfo = addonInfo("demo");

  it("deaktiviert ohne Rückfrage", async () => {
    const path = "/api/v1/addons/demo/enabled";
    core.answer(`PUT ${path}`, addonInfo("demo", { enabled: false }));
    expect((await setAddonEnabled(dialog, demo, false))?.enabled).toBe(false);
    expect(core.writes()).toEqual([{ method: "PUT", path, body: { enabled: false } }]);
  });

  it("aktiviert über die Bestätigung der Berechtigungen", async () => {
    const addon = addonInfo("demo", { enabled: false, confirmRequired: true });
    core.answer("GET /api/v1/addons/demo", addon);
    expect(await answer(setAddonEnabled(dialog, addon, true), false)).toBeNull();
    expect(core.writes()).toEqual([]);
  });

  it("wechselt den Kanal", async () => {
    const path = "/api/v1/addons/demo/channel";
    core.answer(`PUT ${path}`, addonInfo("demo", { channel: "beta" }));
    expect((await setAddonChannel(demo, "beta")).channel).toBe("beta");
    expect(core.writes()).toEqual([{ method: "PUT", path, body: { channel: "beta" } }]);
  });

  it("entfernt erst nach der Bestätigung", async () => {
    const path = "/api/v1/addons/demo";
    core.answer(`DELETE ${path}`, { ok: true });
    expect(await answer(removeAddon(dialog, demo), false)).toBe(false);
    expect(core.writes()).toEqual([]);
    expect(await answer(removeAddon(dialog, demo), true)).toBe(true);
    expect(core.writes()).toEqual([{ method: "DELETE", path }]);
  });
});
