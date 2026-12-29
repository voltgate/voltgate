// Schalter „Lesen ohne Anmeldung“
import type { VoltgateToggle } from "@voltgate/ui";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PublicReadCard } from "../src/pages/users/public-read-card.js";
import { store } from "../src/store.js";
import {
  alertText,
  ApiFailure,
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
await import("../src/pages/users/public-read-card.js");

const SECURITY = "/api/v1/settings/security";

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ "GET /api/v1/system/info": { ...systemInfo(), publicRead: false } });
  signIn();
});
afterEach(() => core.restore());

const open = () => mount<PublicReadCard>("voltgate-public-read-card");
const toggle = (card: PublicReadCard) => find<VoltgateToggle>(card, "voltgate-toggle");

describe("voltgate-public-read-card", () => {
  it("speichert und liest den Stand der Shell neu", async () => {
    core.answer(`PUT ${SECURITY}`, {});
    const card = await open();
    expect(toggle(card).checked).toBe(true);
    await click(toggle(card));
    const body = { publicRead: false };
    expect(core.writes()).toEqual([{ method: "PUT", path: SECURITY, body }]);
    expect(store.info?.publicRead).toBe(false);
    expect(toggle(card).checked).toBe(false);
  });

  it("springt bei einem Fehler zurück", async () => {
    core.answer(`PUT ${SECURITY}`, new ApiFailure(403, "forbidden"));
    const card = await open();
    await click(toggle(card));
    expect(alertText(card)).toBe(coreError("forbidden"));
    expect(toggle(card).checked).toBe(true);
  });
});
