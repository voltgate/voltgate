// Karte und Dialog „Regelung“: Schattenbetrieb nur nach Rückfrage beenden, Parameter ohne ihn speichern
import type { ControlSettings, ShadowStatus } from "@voltgate/sdk/schema";
import type { VoltgateToggle } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ControlCard } from "../src/pages/settings/control-card.js";
import type { ControlDialog } from "../src/pages/settings/control-dialog.js";
import { t } from "../src/store.js";
import {
  alertText,
  answerDialog,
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
  mount,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/settings/control-card.js");

const SETTINGS = "/api/v1/control/settings";
const settings = (more: Partial<ControlSettings> = {}): ControlSettings => ({
  ...{ cycleInterval: 10, dryRun: true, reserve: 100, holdAfterStale: 60 },
  ...more,
});
const shadow = (since: number | null): ShadowStatus =>
  ({ dryRun: since !== null, since, endedAt: null, days: 0, decisions: 0 }) as ShadowStatus;

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    [`GET ${SETTINGS}`]: settings(),
    "GET /api/v1/system/health": { status: "ok", version: "1.0.0", api: "1.0.0", uptime: 0 },
    "GET /api/v1/control/shadow": shadow(0),
  });
});
afterEach(() => core.restore());

describe("voltgate-control-card: Schattenbetrieb", () => {
  const open = async (dryRun = true) => {
    core.answer(`GET ${SETTINGS}`, settings({ dryRun }));
    const card = await mount<ControlCard>("voltgate-control-card");
    core.clear();
    return card;
  };
  const toggle = (card: ControlCard) => find<VoltgateToggle>(card, "voltgate-toggle");

  it("beendet ihn erst nach der Bestätigung", async () => {
    core.answer(`PUT ${SETTINGS}`, settings({ dryRun: false }));
    const card = await open();
    await click(toggle(card));
    expect(core.calls).toEqual([]);
    core.answer("GET /api/v1/control/shadow", shadow(null));
    await answerDialog(card, true);
    const body = { dryRun: false };
    expect(core.writes()).toEqual([{ method: "PUT", path: SETTINGS, body }]);
    expect(toggle(card).checked).toBe(false);
    expect(card.shadow).toEqual(shadow(null));
  });

  it("bei Abbruch bleibt er an, ohne Anfrage", async () => {
    const card = await open();
    await click(toggle(card));
    await answerDialog(card, false);
    expect(core.calls).toEqual([]);
    expect(toggle(card).checked).toBe(true);
  });

  it("beginnt ihn ohne Rückfrage", async () => {
    core.answer(`PUT ${SETTINGS}`, settings());
    const card = await open(false);
    await click(toggle(card));
    expect(core.writes()).toEqual([{ method: "PUT", path: SETTINGS, body: { dryRun: true } }]);
  });

  it("der Schalter springt bei einem Fehler zurück", async () => {
    core.answer(`PUT ${SETTINGS}`, new ApiFailure(500, "internal"));
    const card = await open();
    await click(toggle(card));
    await answerDialog(card, true);
    expect(alertText(card)).toBe(coreError("internal"));
    expect(toggle(card).checked).toBe(true);
  });

  it("übernimmt die im Dialog gespeicherten Werte und schließt ihn", async () => {
    core.answer(`PUT ${SETTINGS}`, settings({ holdAfterStale: 120 }));
    const card = await open();
    await click(button(card, t("shell.control.edit")));
    await click(button(find(card, "voltgate-control-dialog"), t("shell.save")));
    expect(find(card, "[data-testid=fact-stale]").textContent).toBe(
      t("shell.control.facts.staleValue", { seconds: 120 }),
    );
    expect(find(card, "voltgate-control-dialog").hasAttribute("open")).toBe(false);
  });
});

describe("voltgate-control-dialog", () => {
  const saved = vi.fn();
  const open = async () => {
    const dialog = await mount<ControlDialog>("voltgate-control-dialog", {
      ...{ open: true, settings: settings() },
    });
    dialog.addEventListener("saved", (event) => saved((event as CustomEvent).detail));
    return dialog;
  };
  const field = (dialog: ControlDialog, key: string) =>
    find<HTMLInputElement>(dialog, "voltgate-form", `#field-${key}`);
  const save = (dialog: ControlDialog) => click(button(dialog, t("shell.save")));
  beforeEach(() => saved.mockClear());

  it("sendet nur die Felder des Formulars, der Schattenbetrieb bleibt unberührt", async () => {
    core.answer(`PUT ${SETTINGS}`, settings({ reserve: 250 }));
    const dialog = await open();
    expect(findAll(find(dialog, "voltgate-form"), "[data-key=dryRun]")).toEqual([]);
    await fill(field(dialog, "reserve"), "250");
    await save(dialog);
    const body = { cycleInterval: 10, reserve: 250, holdAfterStale: 60 };
    expect(core.writes()).toEqual([{ method: "PUT", path: SETTINGS, body }]);
    expect(saved).toHaveBeenCalledExactlyOnceWith(settings({ reserve: 250 }));
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${SETTINGS}`, settings());
    const dialog = await open();
    await twice(() => button(dialog, t("shell.save")).click());
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(saved).toHaveBeenCalledOnce();
  });

  it("prüft die Werte vor dem Senden", async () => {
    const dialog = await open();
    await fill(field(dialog, "cycleInterval"), "1");
    await save(dialog);
    expect(core.writes()).toEqual([]);
    expect(alertText(find(dialog, "voltgate-form"))).not.toBe("");
  });

  it("zeigt Fehler des Cores am Feld und im Dialog", async () => {
    const fields = { reserve: { code: "max", params: { max: 10_000 } } };
    core.answer(`PUT ${SETTINGS}`, new ApiFailure(422, "settings-invalid", { fields }));
    const dialog = await open();
    await save(dialog);
    expect(alertText(dialog)).toBe(coreError("settings-invalid"));
    expect(find(dialog, "voltgate-form", "[data-key=reserve] [role=alert]").textContent).toBe(
      t("core.settings.error.max", { max: 10_000 }),
    );
    expect(saved).not.toHaveBeenCalled();
  });
});
