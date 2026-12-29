// Dialog „Token anlegen“: Das neue Token erscheint genau einmal
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TokenDialog } from "../src/pages/users/token-dialog.js";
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
  idle,
  mount,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/users/token-dialog.js");

const TOKENS = "/api/v1/auth/tokens";
const TOKEN = "test-token-only-once";
const created = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore({ [`POST ${TOKENS}`]: { token: TOKEN, info: {} } });
  created.mockClear();
});
afterEach(() => core.restore());

async function open(): Promise<TokenDialog> {
  const dialog = await mount<TokenDialog>("voltgate-token-dialog", { open: true });
  dialog.addEventListener("created", created);
  await fill(find(dialog, "input[name=name]"), "Home Assistant");
  await fill(find(dialog, "select[name=scope]"), "control");
  return dialog;
}
const submitButton = (dialog: TokenDialog) => button(dialog, t("shell.security.create"));

describe("voltgate-token-dialog", () => {
  it("legt ein Token an und zeigt es", async () => {
    const dialog = await open();
    await click(submitButton(dialog));
    const body = { name: "Home Assistant", scope: "control" };
    expect(core.writes()).toEqual([{ method: "POST", path: TOKENS, body }]);
    expect(find(dialog, "[data-testid=new-token]").textContent).toBe(TOKEN);
    expect(created).toHaveBeenCalledOnce();
  });

  it("nach dem Schließen steht das Token nirgends mehr", async () => {
    const dialog = await open();
    await click(submitButton(dialog));
    await click(button(dialog, t("shell.users.done")));
    expect(findAll(dialog, "[data-testid=new-token]")).toEqual([]);
    expect(dialog.shadowRoot?.innerHTML).not.toContain(TOKEN);
    expect(dialog.created).toBe("");
  });

  it("zeigt einen Fehler, die Eingaben bleiben", async () => {
    core.answer(`POST ${TOKENS}`, new ApiFailure(400, "validation"));
    const dialog = await open();
    await click(submitButton(dialog));
    expect(alertText(dialog)).toBe(coreError("validation"));
    expect(find<HTMLInputElement>(dialog, "input[name=name]").value).toBe("Home Assistant");
    expect(created).not.toHaveBeenCalled();
  });

  it("ein Doppelklick legt nur ein Token an", async () => {
    const dialog = await open();
    submitButton(dialog).click();
    submitButton(dialog).click();
    await idle();
    expect(core.writes()).toHaveLength(1);
  });

  it("„Abbrechen“ sendet nichts", async () => {
    const dialog = await open();
    await click(button(dialog, t("shell.cancel")));
    expect(core.calls).toEqual([]);
    expect(find<HTMLInputElement>(dialog, "input[name=name]").value).toBe("");
  });
});
