// Karte „Programme (API-Tokens)“: Widerrufen nach Rückfrage
import type { TokenInfo } from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ConfirmDialog } from "../src/confirm-dialog.js";
import type { TokensCard } from "../src/pages/users/tokens-card.js";
import { t } from "../src/store.js";
import {
  alertText,
  answerDialog,
  ApiFailure,
  click,
  coreError,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  hold,
  mount,
  openDialog,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/users/tokens-card.js");

const TOKENS = "/api/v1/auth/tokens";
const token = (id: number): TokenInfo => ({
  ...{ id, name: `Token ${id}`, scope: "read", created: 0, lastUsed: null, createdBy: null },
});

let core: FakeCore;
beforeEach(() => (core = fakeCore({ [`GET ${TOKENS}`]: { tokens: [token(1), token(2)] } })));
afterEach(() => core.restore());

const ids = (card: TokensCard) => findAll(card, "[data-token]").map((each) => each.dataset.token);

/** Öffnet die Karte und klickt beim ersten Token auf „Widerrufen“ */
async function revoke(): Promise<TokensCard> {
  const card = await mount<TokensCard>("voltgate-tokens-card");
  core.clear();
  await click(find(card, '[data-token="1"] voltgate-button'));
  return card;
}

describe("voltgate-tokens-card", () => {
  it("widerruft nach der Bestätigung und lädt die Liste neu", async () => {
    core.answer(`DELETE ${TOKENS}/1`, { ok: true });
    const card = await revoke();
    expect((await openDialog(card)).request?.heading).toBe(
      t("shell.users.revokeTitle", { name: "Token 1" }),
    );
    expect(core.calls).toEqual([]);
    core.answer(`GET ${TOKENS}`, { tokens: [token(2)] });
    await answerDialog(card, true);
    expect(core.writes()).toEqual([{ method: "DELETE", path: `${TOKENS}/1` }]);
    expect(ids(card)).toEqual(["2"]);
  });

  it("zweimal auslösen ergibt eine Anfrage, auch an einer anderen Zeile", async () => {
    const release = hold(core, `DELETE ${TOKENS}/1`, { ok: true });
    const card = await revoke();
    await answerDialog(card, true);
    const other = find(card, '[data-token="2"] voltgate-button');
    expect(other.hasAttribute("disabled")).toBe(true);
    await click(other);
    expect(find<ConfirmDialog>(card, "voltgate-confirm-dialog").open).toBe(false);
    expect(core.writes()).toEqual([{ method: "DELETE", path: `${TOKENS}/1` }]);
    await release();
    expect(other.hasAttribute("disabled")).toBe(false);
  });

  it("sendet bei Abbruch nichts", async () => {
    const card = await revoke();
    await answerDialog(card, false);
    expect(core.calls).toEqual([]);
    expect(ids(card)).toEqual(["1", "2"]);
  });

  it("zeigt einen Fehler, das Token bleibt in der Liste", async () => {
    core.answer(`DELETE ${TOKENS}/1`, new ApiFailure(404, "not-found"));
    const card = await revoke();
    await answerDialog(card, true);
    expect(alertText(card)).toBe(coreError("not-found"));
    expect(ids(card)).toEqual(["1", "2"]);
  });
});
