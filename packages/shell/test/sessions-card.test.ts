// Karte „Sitzungen“: andere Anmeldungen einzeln oder alle auf einmal beenden
import type { LoginSessionEntry } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionsCard } from "../src/pages/account/sessions-card.js";
import {
  alertText,
  ApiFailure,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  hold,
  mount,
  signIn,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/account/sessions-card.js");

const SESSIONS = "/api/v1/auth/sessions";
const session = (id: string, current = false): LoginSessionEntry => ({
  ...{ id, device: "mac", browser: "firefox", created: 0, lastSeen: 0, current },
});
const OWN = session("aaaa", true);

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [`GET ${SESSIONS}`]: { sessions: [OWN, session("bbbb"), session("cccc")] } });
  signIn();
});
afterEach(() => core.restore());

const open = () => mount<SessionsCard>("voltgate-sessions-card");
const ids = (card: SessionsCard) =>
  findAll(card, "[data-session]").map((each) => each.dataset.session);

describe("voltgate-sessions-card", () => {
  it("meldet eine andere Sitzung ab und lädt die Liste neu", async () => {
    core.answer(`DELETE ${SESSIONS}/bbbb`, { ok: true });
    const card = await open();
    core.answer(`GET ${SESSIONS}`, { sessions: [OWN, session("cccc")] });
    await click(find(card, "[data-session=bbbb] voltgate-button"));
    expect(core.writes()).toEqual([{ method: "DELETE", path: `${SESSIONS}/bbbb` }]);
    expect(ids(card)).toEqual(["aaaa", "cccc"]);
  });

  it("meldet alle anderen auf einmal ab", async () => {
    core.answer(`DELETE ${SESSIONS}`, { ok: true });
    const card = await open();
    core.answer(`GET ${SESSIONS}`, { sessions: [OWN] });
    await click(find(card, "[data-testid=end-others]"));
    expect(core.writes()).toEqual([{ method: "DELETE", path: `${SESSIONS}?others=true` }]);
    expect(ids(card)).toEqual(["aaaa"]);
    expect(findAll(card, "[data-testid=end-others]")).toEqual([]);
  });

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `DELETE ${SESSIONS}/bbbb`, { ok: true });
    const card = await open();
    await twice(() => find(card, "[data-session=bbbb] voltgate-button").click());
    expect(core.writes()).toHaveLength(1);
    expect(find(card, "[data-testid=end-others]").hasAttribute("disabled")).toBe(true);
    await release();
    expect(card.busy).toBe(false);
  });

  it("die eigene Sitzung hat keinen Knopf", async () => {
    expect(findAll(await open(), "[data-session=aaaa] voltgate-button")).toEqual([]);
  });

  it("zeigt einen Fehler, die Liste bleibt", async () => {
    core.answer(`DELETE ${SESSIONS}/bbbb`, new ApiFailure(404, "session-not-found"));
    const card = await open();
    await click(find(card, "[data-session=bbbb] voltgate-button"));
    expect(alertText(card)).toBe(coreError("session-not-found"));
    expect(ids(card)).toHaveLength(3);
  });
});
