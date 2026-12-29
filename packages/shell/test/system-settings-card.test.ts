// Karte „Historie“: speichert nur ihre eigenen Felder der Systemeinstellungen
import type { SystemSettings } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SystemSettingsCard } from "../src/pages/settings/system-settings-card.js";
import { t } from "../src/store.js";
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
  mount,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/settings/system-settings-card.js");

const SYSTEM = "/api/v1/settings/system";
const SETTINGS: SystemSettings = {
  ...{ houseName: "Zuhause", timezone: "Europe/Berlin", latitude: 48, longitude: 8 },
  ...{ historyFlushInterval: 300, retention1m: 30 },
};

let core: FakeCore;
beforeEach(() => (core = fakeCore({ [`GET ${SYSTEM}`]: SETTINGS })));
afterEach(() => core.restore());

const open = () => mount<SystemSettingsCard>("voltgate-system-settings-card");
const field = (card: SystemSettingsCard, key: string) =>
  find<HTMLInputElement>(card, "voltgate-form", `#field-${key}`);
const save = (card: SystemSettingsCard) => click(button(card, t("shell.save")));

describe("voltgate-system-settings-card", () => {
  it("speichert Schreibintervall und Aufbewahrung, nicht den Standort", async () => {
    core.answer(`PUT ${SYSTEM}`, { ...SETTINGS, retention1m: 90 });
    const card = await open();
    await fill(field(card, "retention1m"), "90");
    await save(card);
    const body = { historyFlushInterval: 300, retention1m: 90 };
    expect(core.writes()).toEqual([{ method: "PUT", path: SYSTEM, body }]);
    expect(find(card, "[role=status]").textContent).toBe(t("shell.system.saved"));
    await fill(field(card, "retention1m"), "60");
    expect(findAll(card, "[role=status]")).toEqual([]);
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${SYSTEM}`, SETTINGS);
    const card = await open();
    await twice(() => button(card, t("shell.save")).click());
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(card.busy).toBe(false);
  });

  it("prüft die Werte vor dem Senden", async () => {
    const card = await open();
    await fill(field(card, "retention1m"), "0");
    await save(card);
    expect(core.writes()).toEqual([]);
    expect(alertText(find(card, "voltgate-form"))).not.toBe("");
  });

  it("zeigt Fehler des Cores am Feld und in der Karte, die Eingabe bleibt", async () => {
    const fields = { retention1m: { code: "max", params: { max: 3650 } } };
    core.answer(`PUT ${SYSTEM}`, new ApiFailure(422, "settings-invalid", { fields }));
    const card = await open();
    await fill(field(card, "retention1m"), "90");
    await save(card);
    expect(alertText(card)).toBe(coreError("settings-invalid"));
    expect(find(card, "voltgate-form", "[data-key=retention1m] [role=alert]").textContent).toBe(
      t("core.settings.error.max", { max: 3650 }),
    );
    expect(field(card, "retention1m").value).toBe("90");
    expect(findAll(card, "[role=status]")).toEqual([]);
  });
});
