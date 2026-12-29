// Anmeldung: richtiges und falsches Passwort, Sperre nach Fehlversuchen
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type LoginPage, setLoginNotice } from "../src/pages/login.js";
import { store } from "../src/store.js";
import {
  alertText,
  ApiFailure,
  coreError,
  type FakeCore,
  fakeCore,
  fill,
  find,
  findAll,
  hold,
  mount,
  signIn,
  submit,
  systemInfo,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");

const LOGIN = "/api/v1/auth/login";

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ "GET /api/v1/system/info": systemInfo() });
  signIn(null);
  location.hash = "#/login";
});
afterEach(() => {
  core.restore();
  sessionStorage.clear();
  location.hash = "";
});

/** Öffnet die Seite, füllt sie aus und sendet sie ab */
async function login(): Promise<LoginPage> {
  const page = await mount<LoginPage>("voltgate-login-page");
  await fill(find(page, "input[name=login]"), " Ada ");
  await fill(find(page, "input[name=password]"), " test password ");
  await submit(page);
  return page;
}

describe("voltgate-login-page", () => {
  it("meldet an, liest die Sitzung und geht zur Übersicht", async () => {
    core.answer(`POST ${LOGIN}`, { ok: true });
    await login();
    // Der Anmeldename wird gekürzt, das Passwort nie
    const body = { login: "Ada", password: " test password " };
    expect(core.writes()).toEqual([{ method: "POST", path: LOGIN, body }]);
    expect(store.info?.session.user?.login).toBe("ada");
    expect(location.hash).toBe("#/overview");
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `POST ${LOGIN}`, { ok: true });
    const page = await mount<LoginPage>("voltgate-login-page");
    await twice(() => submit(page));
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(location.hash).toBe("#/overview");
  });

  it("bleibt auf der Seite, von der die Anmeldung kam", async () => {
    core.answer(`POST ${LOGIN}`, { ok: true });
    location.hash = "#/account";
    await login();
    expect(location.hash).toBe("#/account");
  });

  it.each([
    ["falsches Passwort", 401, "invalid-credentials", {}],
    ["Sperre nach Fehlversuchen", 429, "login-locked", { retryAfter: 30 }],
  ])("%s: zeigt den Grund und bleibt abgemeldet", async (_name, status, code, details) => {
    core.answer(`POST ${LOGIN}`, new ApiFailure(status, code, details));
    const page = await login();
    expect(alertText(page)).toBe(coreError(code, details));
    expect(store.info?.session.user).toBeNull();
    expect(location.hash).toBe("#/login");
    expect(find(page, "voltgate-button").hasAttribute("disabled")).toBe(false);
  });

  it("der Hinweis nach einem Backup-Import bleibt bis zur Anmeldung", async () => {
    setLoginNotice();
    core.answer(`POST ${LOGIN}`, new ApiFailure(401, "invalid-credentials"));
    expect(findAll(await login(), "[data-testid=login-notice]")).toHaveLength(1);
    core.answer(`POST ${LOGIN}`, { ok: true });
    await login();
    const next = await mount<LoginPage>("voltgate-login-page");
    expect(findAll(next, "[data-testid=login-notice]")).toEqual([]);
  });
});
