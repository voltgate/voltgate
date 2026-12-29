// Dialog „Passwort ändern“ in „Mein Konto“
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PasswordDialog } from "../src/pages/account/password-dialog.js";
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
  mount,
  submit,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/account/password-dialog.js");

const PASSWORD = "/api/v1/auth/password";
const changed = vi.fn();
const closed = vi.fn();

let core: FakeCore;
beforeEach(() => {
  core = fakeCore();
  changed.mockClear();
  closed.mockClear();
});
afterEach(() => core.restore());

const field = (dialog: PasswordDialog, name: string) =>
  find<HTMLInputElement>(dialog, `input[name=${name}]`);

async function open(password = "12345678", confirm = password): Promise<PasswordDialog> {
  const dialog = await mount<PasswordDialog>("voltgate-password-dialog", { open: true });
  dialog.addEventListener("changed", changed);
  dialog.addEventListener("voltgate-close", closed);
  await fill(field(dialog, "current"), "old password");
  await fill(field(dialog, "new"), password);
  await fill(field(dialog, "confirm"), confirm);
  return dialog;
}

describe("voltgate-password-dialog", () => {
  it("ändert das Passwort, leert die Felder und schließt", async () => {
    core.answer(`PUT ${PASSWORD}`, { ok: true });
    const dialog = await open();
    await click(button(dialog, t("shell.security.change")));
    const body = { current: "old password", password: "12345678" };
    expect(core.writes()).toEqual([{ method: "PUT", path: PASSWORD, body }]);
    expect(changed).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(field(dialog, "new").value).toBe("");
  });

  it.each([
    ["zu kurz", "1234567", "1234567", "tooShort"],
    ["abweichende Wiederholung", "12345678", "12345679", "mismatch"],
  ])("%s: Meldung ohne Anfrage", async (_name, password, confirm, key) => {
    const dialog = await open(password, confirm);
    await submit(dialog);
    expect(alertText(dialog)).toBe(t(`shell.setup.${key}`));
    expect(core.calls).toEqual([]);
  });

  it("ein falsches aktuelles Passwort steht im offenen Dialog", async () => {
    core.answer(`PUT ${PASSWORD}`, new ApiFailure(401, "invalid-credentials"));
    const dialog = await open();
    await submit(dialog);
    expect(alertText(dialog)).toBe(coreError("invalid-credentials"));
    expect(changed).not.toHaveBeenCalled();
    expect(closed).not.toHaveBeenCalled();
  });

  it("„Abbrechen“ sendet nichts und leert die Felder", async () => {
    const dialog = await open();
    await click(button(dialog, t("shell.cancel")));
    expect(closed).toHaveBeenCalledOnce();
    expect(field(dialog, "current").value).toBe("");
    expect(core.calls).toEqual([]);
  });
});
