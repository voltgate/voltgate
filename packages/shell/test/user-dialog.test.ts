// Dialog „Benutzer anlegen“: Startpasswort genau einmal, danach weiter zum neuen Benutzer
import type { UserInfo, UserRole } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserDialog } from "../src/pages/users/user-dialog.js";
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
  mount,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/users/user-dialog.js");

const USERS = "/api/v1/users";
const PASSWORD = "apfel-birne-kirsche-1234";
const created = (role: UserRole) => ({
  password: PASSWORD,
  user: { id: 7, name: "Jörg Müller", login: "joerg", role } as UserInfo,
});
const reported = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [`POST ${USERS}`]: created("user") });
  location.hash = "#/users";
  reported.mockClear();
});
afterEach(() => {
  core.restore();
  location.hash = "";
});

async function open(): Promise<UserDialog> {
  const dialog = await mount<UserDialog>("voltgate-user-dialog", { open: true });
  dialog.addEventListener("created", reported);
  await fill(find(dialog, "input[name=name]"), " Jörg Müller ");
  return dialog;
}
const create = (dialog: UserDialog) => click(button(dialog, t("shell.users.createSubmit")));
const shown = (dialog: UserDialog) => findAll(dialog, "voltgate-password-shown");

describe("voltgate-user-dialog", () => {
  it("legt einen User mit vorgeschlagenem Anmeldenamen an und zeigt das Startpasswort", async () => {
    const dialog = await open();
    await create(dialog);
    const body = { name: "Jörg Müller", login: "joerg", role: "user" };
    expect(core.writes()).toEqual([{ method: "POST", path: USERS, body }]);
    const password = find(dialog, "voltgate-password-shown", "[data-testid=start-password]");
    expect(password.textContent).toBe(PASSWORD);
    expect(reported).toHaveBeenCalledOnce();
  });

  it("danach geht es zum Benutzer, das Passwort verschwindet", async () => {
    const dialog = await open();
    await create(dialog);
    await click(button(dialog, t("shell.users.toGrants")));
    expect(location.hash).toBe("#/users/7");
    expect(shown(dialog)).toEqual([]);
    expect(dialog.created).toBeUndefined();
  });

  it("sendet Rolle Admin und den von Hand geänderten Anmeldenamen", async () => {
    core.answer(`POST ${USERS}`, created("admin"));
    const dialog = await open();
    await fill(find(dialog, "input[name=login]"), "chef");
    await fill(find(dialog, "input[name=name]"), "Jörg");
    await click(find(dialog, "voltgate-mode-switch", "button[data-value=admin]"));
    await create(dialog);
    expect(core.writes()[0].body).toEqual({ name: "Jörg", login: "chef", role: "admin" });
    expect(button(dialog, t("shell.users.done"))).toBeDefined();
  });

  it("zeigt einen Fehler, die Eingaben bleiben", async () => {
    core.answer(`POST ${USERS}`, new ApiFailure(409, "login-exists"));
    const dialog = await open();
    await create(dialog);
    expect(alertText(dialog)).toBe(coreError("login-exists"));
    expect(find<HTMLInputElement>(dialog, "input[name=login]").value).toBe("joerg");
    expect(shown(dialog)).toEqual([]);
    expect(reported).not.toHaveBeenCalled();
  });

  it("„Abbrechen“ sendet nichts und leert das Formular", async () => {
    const dialog = await open();
    await click(button(dialog, t("shell.cancel")));
    expect(core.calls).toEqual([]);
    expect(find<HTMLInputElement>(dialog, "input[name=login]").value).toBe("");
  });
});
