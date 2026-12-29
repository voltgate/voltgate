// „Mein Konto“: Abmelden
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AccountPage } from "../src/pages/account/index.js";
import { store, t } from "../src/store.js";
import {
  alertText,
  ApiFailure,
  button,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  mount,
  signIn,
  systemInfo,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/account/index.js");

const LOGOUT = "/api/v1/auth/logout";

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({
    "GET /api/v1/auth/sessions": { sessions: [] },
    "GET /api/v1/i18n": { locales: [] },
    "GET /api/v1/system/info": systemInfo(null),
  });
  signIn();
  location.hash = "#/account";
});
afterEach(() => {
  core.restore();
  location.hash = "";
});

async function logout(): Promise<AccountPage> {
  const page = await mount<AccountPage>("voltgate-account-page");
  await click(button(page, t("shell.login.logout")));
  return page;
}

describe("voltgate-account-page", () => {
  it("meldet ab und geht zur Übersicht", async () => {
    core.answer(`POST ${LOGOUT}`, { ok: true });
    const page = await logout();
    expect(core.writes()).toEqual([{ method: "POST", path: LOGOUT }]);
    expect(store.info?.session.user).toBeNull();
    expect(find(page, "voltgate-login-page")).toBeDefined();
    expect(location.hash).toBe("#/overview");
  });

  it("bleibt bei einem Fehler angemeldet auf der Seite", async () => {
    core.answer(`POST ${LOGOUT}`, new ApiFailure(500, "internal"));
    const page = await logout();
    expect(alertText(page)).toBe(coreError("internal"));
    expect(store.info?.session.user?.login).toBe("ada");
    expect(location.hash).toBe("#/account");
  });
});
