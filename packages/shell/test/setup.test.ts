// Erster Start: ersten Admin anlegen
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SetupPage } from "../src/pages/setup.js";
import { store, t } from "../src/store.js";
import {
  alertText,
  ApiFailure,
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
await import("../src/pages/setup.js");

const SETUP = "/api/v1/auth/setup";

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ "GET /api/v1/system/info": systemInfo() });
  signIn(null);
  location.hash = "#/setup";
});
afterEach(() => {
  core.restore();
  location.hash = "";
});

async function setup(password: string, confirm = password): Promise<SetupPage> {
  const page = await mount<SetupPage>("voltgate-setup-page");
  await fill(find(page, "input[name=name]"), " Ada Admin ");
  await fill(find(page, "input[name=login]"), "ada ");
  await fill(find(page, "input[name=password]"), password);
  await fill(find(page, "input[name=confirm]"), confirm);
  await submit(page);
  return page;
}

describe("voltgate-setup-page", () => {
  it("legt den Admin an und geht angemeldet zur Übersicht", async () => {
    core.answer(`POST ${SETUP}`, { ok: true });
    await setup("12345678");
    const body = { name: "Ada Admin", login: "ada", password: "12345678" };
    expect(core.writes()).toEqual([{ method: "POST", path: SETUP, body }]);
    expect(store.info?.session.authenticated).toBe(true);
    expect(location.hash).toBe("#/overview");
  });

  it.each([
    ["zu kurzes Passwort", "1234567", "1234567", "tooShort"],
    ["abweichende Wiederholung", "12345678", "12345679", "mismatch"],
  ])("%s: Meldung ohne Anfrage", async (_name, password, confirm, key) => {
    const page = await setup(password, confirm);
    expect(alertText(page)).toBe(t(`shell.setup.${key}`));
    expect(core.calls).toEqual([]);
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `POST ${SETUP}`, { ok: true });
    const page = await setup("12345678");
    await submit(page);
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(location.hash).toBe("#/overview");
  });

  it("zeigt einen Fehler des Cores", async () => {
    core.answer(`POST ${SETUP}`, new ApiFailure(409, "setup-done"));
    const page = await setup("12345678");
    expect(alertText(page)).toBe(coreError("setup-done"));
    expect(location.hash).toBe("#/setup");
  });
});
