// „Neues Passwort festlegen“ nach der Anmeldung mit einem Startpasswort
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PasswordRequiredPage } from "../src/pages/password-required.js";
import { store, t } from "../src/store.js";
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
  hold,
  mount,
  signIn,
  submit,
  systemInfo,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/password-required.js");

const PASSWORD = "/api/v1/auth/password";
const LOGOUT = "/api/v1/auth/logout";
const INFO = "GET /api/v1/system/info";
const START = {
  scope: "read" as const,
  user: { id: 2, name: "Uli User", login: "uli", role: "user" as const, passwordChange: true },
};

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [INFO]: systemInfo() });
  signIn(START);
});
afterEach(() => core.restore());

const open = () => mount<PasswordRequiredPage>("voltgate-password-required");
async function change(password: string, confirm = password): Promise<PasswordRequiredPage> {
  const page = await open();
  await fill(find(page, "input[name=new]"), password);
  await fill(find(page, "input[name=confirm]"), confirm);
  await submit(page);
  return page;
}

describe("voltgate-password-required", () => {
  it("setzt das neue Passwort ohne das bisherige und liest die Sitzung neu", async () => {
    core.answer(`PUT ${PASSWORD}`, { ok: true });
    await change("12345678");
    const body = { password: "12345678" };
    expect(core.writes()).toEqual([{ method: "PUT", path: PASSWORD, body }]);
    expect(store.info?.session.user?.passwordChange).toBe(false);
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${PASSWORD}`, { ok: true });
    const page = await change("12345678");
    await submit(page);
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(page.busy).toBe(false);
  });

  it("eine abweichende Wiederholung sendet nichts", async () => {
    const page = await change("12345678", "12345679");
    expect(alertText(page)).toBe(t("shell.setup.mismatch"));
    expect(core.calls).toEqual([]);
  });

  it("zeigt einen Fehler, das Startpasswort gilt weiter", async () => {
    core.answer(`PUT ${PASSWORD}`, new ApiFailure(400, "validation"));
    const page = await change("12345678");
    expect(alertText(page)).toBe(coreError("validation"));
    expect(store.info?.session.user?.passwordChange).toBe(true);
  });

  it("meldet ab", async () => {
    core.answer(`POST ${LOGOUT}`, { ok: true });
    core.answer(INFO, systemInfo(null));
    await click(button(await open(), t("shell.login.logout")));
    expect(core.writes()).toEqual([{ method: "POST", path: LOGOUT }]);
    expect(store.info?.session.user).toBeNull();
  });

  it("zeigt einen Fehler beim Abmelden", async () => {
    core.answer(`POST ${LOGOUT}`, new ApiFailure(500, "internal"));
    const page = await open();
    await click(button(page, t("shell.login.logout")));
    expect(alertText(page)).toBe(coreError("internal"));
  });
});
