// Karte „Benachrichtigungen“: Umschalten, Rechte, Hinweise, Erkennung mit Dialog, Fehler vom Core
import type {
  AssetNotifications,
  NotificationKind,
  NotificationMode,
  SessionInfo,
} from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DeviceNotificationsCard } from "../src/pages/devices/notifications-card.js";
import { t } from "../src/store.js";
import { assetInfo } from "./device-fixtures.js";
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
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/notifications-card.js");

const NS = "shell.devices.notifications";
const PATH = "/api/v1/assets/washer/notifications";
const FINISHED = `PUT ${PATH}/rules/finished`;
const RUN = `PUT ${PATH}/run`;

type Modes = Partial<Record<NotificationKind, NotificationMode>>;

function info(modes: Modes = {}, more: Partial<AssetNotifications> = {}): AssetNotifications {
  const all: Modes = { started: "off", finished: "off", unreachable: "always", ...modes };
  const rules = Object.entries(all).map(([kind, mode]) => ({ kind, mode }));
  return {
    ...{ asset: "washer", rules: rules as AssetNotifications["rules"], running: false },
    ...{ run: { source: "power", threshold: 10, delay: 5 }, delivery: "ready" },
    ...more,
  };
}

const USER: Partial<SessionInfo> = { scope: "control", switchable: [] };

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [`GET ${PATH}`]: info() });
  signIn();
});
afterEach(() => core.restore());

async function open(): Promise<DeviceNotificationsCard> {
  const asset = assetInfo("washer", { name: "Waschmaschine", switchable: false });
  const card = await mount<DeviceNotificationsCard>("voltgate-device-notifications-card", {
    asset,
  });
  core.emit("notifications", { asset: null });
  await idle();
  core.clear();
  return card;
}

const row = (card: DeviceNotificationsCard, kind: NotificationKind) =>
  find(card, `[data-kind=${kind}]`);
const modeSwitch = (card: DeviceNotificationsCard, kind: NotificationKind) =>
  find(card, `[data-kind=${kind}] voltgate-mode-switch`);
const choose = (card: DeviceNotificationsCard, kind: NotificationKind, mode: NotificationMode) =>
  click(find(modeSwitch(card, kind), `[data-value=${mode}]`));
const shown = (card: DeviceNotificationsCard, kind: NotificationKind) =>
  find(modeSwitch(card, kind), "[aria-checked=true]").textContent.trim();
const testId = (card: DeviceNotificationsCard, id: string) =>
  findAll(card, `[data-testid=${id}]`).map((each) => each.textContent.trim());

describe("voltgate-device-notifications-card: Meldungen", () => {
  it("speichert die gewählte Einstellung und nennt den nächsten Lauf", async () => {
    core.answer(FINISHED, info({ finished: "once" }));
    const card = await open();
    expect(findAll(card, "[data-kind]").map((each) => each.dataset.kind)).toEqual([
      ...["started", "finished", "unreachable"],
    ]);
    await choose(card, "finished", "once");
    expect(core.writes()).toEqual([
      { method: "PUT", path: `${PATH}/rules/finished`, body: { mode: "once" } },
    ]);
    expect(shown(card, "finished")).toBe("Nur einmal");
    expect(row(card, "finished").textContent).toContain(t(`${NS}.onceNext`));
  });

  it("nennt bei einem laufenden Gerät das Ende dieses Laufs", async () => {
    core.answer(`GET ${PATH}`, info({ started: "once", finished: "once" }, { running: true }));
    const card = await open();
    expect(row(card, "finished").textContent).toContain(t(`${NS}.onceCurrent`));
    expect(row(card, "started").textContent).toContain(t(`${NS}.onceNext`));
    expect(row(card, "unreachable").querySelector("small")).toBeNull();
  });

  it("ein Fehler erscheint in der Karte, der Umschalter springt zurück", async () => {
    core.answer(FINISHED, new ApiFailure(404, "asset-not-found"));
    const card = await open();
    await choose(card, "finished", "always");
    expect(alertText(card)).toBe(coreError("asset-not-found"));
    expect(shown(card, "finished")).toBe("Aus");
  });

  it("lädt bei Änderungen dieses Geräts neu, nicht bei anderen", async () => {
    core.answer(`GET ${PATH}`, info({ finished: "once" }));
    const card = await open();
    core.emit("notifications", { asset: "dryer" });
    await idle();
    expect(core.calls).toEqual([]);
    core.answer(`GET ${PATH}`, info());
    core.emit("notifications", { asset: "washer" });
    await idle();
    expect(shown(card, "finished")).toBe("Aus");
  });

  it("ein Fehler beim Laden erscheint statt der Einstellungen", async () => {
    core.answer(`GET ${PATH}`, new ApiFailure(404, "asset-not-found"));
    const card = await open();
    expect(alertText(card)).toBe(coreError("asset-not-found"));
    expect(findAll(card, "[data-kind]")).toEqual([]);
  });
});

describe("voltgate-device-notifications-card: Rechte", () => {
  it("Benutzer ändern „Gestartet“ und „Fertig“, der Rest ist Text", async () => {
    signIn(USER);
    const card = await open();
    for (const kind of ["started", "finished"] as const) modeSwitch(card, kind);
    expect(row(card, "unreachable").querySelector("voltgate-mode-switch")).toBeNull();
    expect(testId(card, "mode")).toEqual(["Immer"]);
    expect(testId(card, "detection")).toEqual(["Fertig, wenn 5 min lang höchstens 10 W"]);
    expect(findAll(card, "voltgate-button")).toEqual([]);
  });

  it("ohne Anmeldung ist alles nur Text", async () => {
    signIn(null);
    const card = await open();
    expect(findAll(card, "voltgate-mode-switch, voltgate-button")).toEqual([]);
    expect(testId(card, "mode")).toEqual(["Aus", "Aus", "Immer"]);
  });
});

describe("voltgate-device-notifications-card: Zustellung", () => {
  it.each([
    ["missing", [t(`${NS}.delivery.missing`)]],
    ["no-channel", [t(`${NS}.delivery.no-channel`)]],
    ["ready", []],
  ] as const)("Hinweis bei „%s“", async (delivery, expected) => {
    core.answer(`GET ${PATH}`, info({}, { delivery }));
    expect(testId(await open(), "delivery")).toHaveLength(expected.length);
  });
});

describe("voltgate-device-notifications-card: Erkennung", () => {
  const field = (card: DeviceNotificationsCard, key: string) =>
    find<HTMLInputElement>(card, "voltgate-form", `[data-key="${key}"] input`);
  const edit = async (card: DeviceNotificationsCard) => click(button(card, t(`${NS}.edit`)));

  it("speichert Schwelle und Wartezeit", async () => {
    core.answer(RUN, info({}, { run: { source: "power", threshold: 4, delay: 12 } }));
    const card = await open();
    await edit(card);
    await fill(field(card, "threshold"), "4");
    await fill(field(card, "delay"), "12");
    await click(button(card, t("shell.save")));
    expect(core.writes()).toEqual([
      { method: "PUT", path: `${PATH}/run`, body: { threshold: 4, delay: 12 } },
    ]);
    expect(findAll(card, "voltgate-dialog")).toEqual([]);
    expect(testId(card, "detection")).toEqual(["Fertig, wenn 12 min lang höchstens 4 W"]);
  });

  it("die Wallbox kennt nur die Wartezeit", async () => {
    const charger = { source: "charger", threshold: 10, delay: 5 } as const;
    core.answer(`GET ${PATH}`, info({}, { run: charger }));
    core.answer(RUN, info({}, { run: { ...charger, delay: 8 } }));
    const card = await open();
    expect(testId(card, "detection")).toEqual([t(`${NS}.detectCharger`, { delay: 5 })]);
    await edit(card);
    expect(findAll(find(card, "voltgate-form"), "[data-key=threshold]")).toEqual([]);
    await fill(field(card, "delay"), "8");
    await click(button(card, t("shell.save")));
    expect(core.writes()[0]?.body).toEqual({ threshold: 10, delay: 8 });
  });

  it("ungültige Werte sendet die Karte nicht, ein Fehler vom Core bleibt im Dialog", async () => {
    core.answer(RUN, new ApiFailure(422, "notification-kind-invalid", { id: "washer" }));
    const card = await open();
    await edit(card);
    await fill(field(card, "delay"), "90");
    await click(button(card, t("shell.save")));
    expect(core.writes()).toEqual([]);
    await fill(field(card, "delay"), "9");
    await click(button(card, t("shell.save")));
    expect(alertText(card)).toContain(coreError("notification-kind-invalid"));
    expect(findAll(card, "voltgate-dialog")).toHaveLength(1);
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, RUN, info());
    const card = await open();
    await edit(card);
    await twice(() => button(card, t("shell.save")).click());
    expect(core.writes()).toHaveLength(1);
    await release();
  });

  it("nur Schalter: keine Zeile zur Erkennung", async () => {
    core.answer(`GET ${PATH}`, info({}, { run: null }));
    const card = await open();
    expect(testId(card, "detection")).toEqual([]);
    expect(findAll(card, "voltgate-button")).toEqual([]);
  });
});
