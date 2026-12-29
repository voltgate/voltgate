// Karte eines Benutzers: Speichern, Passwort zurücksetzen und Löschen
import type { UserInfo } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfirmDialog } from "../src/confirm-dialog.js";
import type { UserCard } from "../src/pages/users/user-card.js";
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
  signIn,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/users/user-card.js");

const USER = "/api/v1/users/7";
const uli: UserInfo = {
  ...{ id: 7, name: "Uli User", login: "uli", role: "user", passwordChange: false },
  ...{ lastLogin: null, grants: [] },
};
const changed = vi.fn();
const deleted = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore();
  signIn();
  changed.mockClear();
  deleted.mockClear();
});
afterEach(() => core.restore());

async function open(user = uli, admins = 1): Promise<UserCard> {
  const card = await mount<UserCard>("voltgate-user-card", { user, admins });
  card.addEventListener("changed", changed);
  card.addEventListener("deleted", deleted);
  return card;
}
const press = (card: UserCard, key: string) => click(button(card, t(key)));

describe("voltgate-user-card: Speichern", () => {
  it("sendet Name, Anmeldename und Rolle und wartet auf die Freigaben", async () => {
    core.answer(`PUT ${USER}`, uli);
    const card = await open();
    let finish = () => {};
    card.addEventListener("save", (event) => {
      const { wait } = (event as CustomEvent<{ wait: Promise<void>[] }>).detail;
      wait.push(new Promise((resolve) => (finish = resolve)));
    });
    await fill(find(card, "input[name=name]"), " Uli Neu ");
    await fill(find(card, "input[name=login]"), "uli.neu");
    await press(card, "shell.save");
    const body = { name: "Uli Neu", login: "uli.neu", role: "user" };
    expect(core.writes()).toEqual([{ method: "PUT", path: USER, body }]);
    expect(findAll(card, "[role=status]")).toEqual([]);
    finish();
    await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce());
    await card.updateComplete;
    expect(find(card, "[role=status]").textContent).toBe(t("shell.users.saved"));
  });

  it("zeigt einen Fehler, der Entwurf bleibt", async () => {
    core.answer(`PUT ${USER}`, new ApiFailure(409, "login-exists"));
    const card = await open();
    await fill(find(card, "input[name=login]"), "ada");
    await press(card, "shell.save");
    expect(alertText(card)).toBe(coreError("login-exists"));
    expect(find<HTMLInputElement>(card, "input[name=login]").value).toBe("ada");
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("voltgate-user-card: Passwort zurücksetzen", () => {
  const RESET = `${USER}/password`;

  it("zeigt nach der Bestätigung das neue Startpasswort", async () => {
    core.answer(`POST ${RESET}`, { password: "apfel-birne-kirsche-1234" });
    const card = await open();
    await press(card, "shell.users.resetPassword");
    expect(core.calls).toEqual([]);
    await answerDialog(card, true);
    expect(core.writes()).toEqual([{ method: "POST", path: RESET }]);
    const password = find(card, "voltgate-password-shown", "[data-testid=start-password]");
    expect(password.textContent).toBe("apfel-birne-kirsche-1234");
    expect(changed).toHaveBeenCalledOnce();
  });

  it("ein anderer Benutzer sieht das Passwort nicht", async () => {
    core.answer(`POST ${RESET}`, { password: "apfel-birne-kirsche-1234" });
    const card = await open();
    await press(card, "shell.users.resetPassword");
    await answerDialog(card, true);
    card.user = { ...uli, id: 8 };
    await card.updateComplete;
    expect(findAll(card, "voltgate-password-shown")).toEqual([]);
  });

  it("sendet bei Abbruch nichts", async () => {
    const card = await open();
    await press(card, "shell.users.resetPassword");
    await answerDialog(card, false);
    expect(core.calls).toEqual([]);
  });

  it("zeigt einen Fehler", async () => {
    core.answer(`POST ${RESET}`, new ApiFailure(404, "user-not-found"));
    const card = await open();
    await press(card, "shell.users.resetPassword");
    await answerDialog(card, true);
    expect(alertText(card)).toBe(coreError("user-not-found"));
  });
});

describe("voltgate-user-card: Löschen", () => {
  it("zweimal auslösen ergibt eine Anfrage, solange sind alle Knöpfe gesperrt", async () => {
    const release = hold(core, `DELETE ${USER}`, { ok: true });
    const card = await open();
    await press(card, "shell.users.delete");
    await answerDialog(card, true);
    await press(card, "shell.users.delete");
    expect(find<ConfirmDialog>(card, "voltgate-confirm-dialog").open).toBe(false);
    expect(core.writes()).toHaveLength(1);
    for (const key of ["shell.users.delete", "shell.users.resetPassword", "shell.save"])
      expect(button(card, t(key)).hasAttribute("disabled")).toBe(true);
    await release();
    expect(deleted).toHaveBeenCalledOnce();
  });

  it("löscht nach der Bestätigung", async () => {
    core.answer(`DELETE ${USER}`, { ok: true });
    const card = await open();
    await press(card, "shell.users.delete");
    expect(core.calls).toEqual([]);
    await answerDialog(card, true);
    expect(core.writes()).toEqual([{ method: "DELETE", path: USER }]);
    expect(deleted).toHaveBeenCalledOnce();
  });

  it("sendet bei Abbruch nichts", async () => {
    const card = await open();
    await press(card, "shell.users.delete");
    await answerDialog(card, false);
    expect(core.calls).toEqual([]);
    expect(deleted).not.toHaveBeenCalled();
  });

  it("zeigt einen Fehler", async () => {
    core.answer(`DELETE ${USER}`, new ApiFailure(409, "last-admin"));
    const card = await open();
    await press(card, "shell.users.delete");
    await answerDialog(card, true);
    expect(alertText(card)).toBe(coreError("last-admin"));
    expect(deleted).not.toHaveBeenCalled();
  });

  it.each([
    ["sich selbst", { ...uli, id: 1 }, 2, "self-delete"],
    ["den letzten Admin", { ...uli, role: "admin" as const }, 1, "last-admin"],
  ])("ist für %s gesperrt", async (_name, user, admins, code) => {
    const remove = button(await open(user, admins), t("shell.users.delete"));
    expect(remove.hasAttribute("disabled")).toBe(true);
    expect(remove.title).toBe(coreError(code));
  });
});
