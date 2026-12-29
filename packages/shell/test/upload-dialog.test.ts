// Dialog „Addon hochladen“: nur mit Datei und Haken, ZIP als Body, Fehler bleibt im Dialog
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonUploadDialog } from "../src/pages/addons/upload-dialog.js";
import { t } from "../src/store.js";
import { addonInfo } from "./addon-fixtures.js";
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
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/addons/upload-dialog.js");

const zip = new File(["PK"], "demo.zip", { type: "application/zip" });

let core: FakeCore;
beforeEach(() => (core = fakeCore()));
afterEach(() => core.restore());

const open = () => mount<AddonUploadDialog>("voltgate-addon-upload-dialog", { open: true });
const installButton = (dialog: AddonUploadDialog) => button(dialog, t("shell.addons.install"));

async function choose(dialog: AddonUploadDialog, file: File): Promise<void> {
  const input = find<HTMLInputElement>(dialog, "input[type=file]");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new Event("change"));
  await dialog.updateComplete;
}
const accept = (dialog: AddonUploadDialog) =>
  fill(find<HTMLInputElement>(dialog, "[name=accept]"), true);

describe("voltgate-addon-upload-dialog", () => {
  it("sendet ohne Datei oder ohne Haken nichts", async () => {
    const withoutFile = await open();
    await accept(withoutFile);
    await click(installButton(withoutFile));
    withoutFile.remove();
    const withoutAccept = await open();
    await choose(withoutAccept, zip);
    expect(installButton(withoutAccept).hasAttribute("disabled")).toBe(true);
    await click(installButton(withoutAccept));
    expect(core.calls).toEqual([]);
  });

  it("sendet das ZIP als Body, meldet das Ergebnis und schließt", async () => {
    core.answer("POST /api/v1/addons", {
      addon: addonInfo("demo", { version: "1.1.0" }),
      previousVersion: "1.0.0",
    });
    const dialog = await open();
    const installed = vi.fn();
    const closed = vi.fn();
    dialog.addEventListener("installed", (event) => installed((event as CustomEvent).detail));
    dialog.addEventListener("voltgate-close", closed);
    await choose(dialog, zip);
    await accept(dialog);
    await click(installButton(dialog));
    const [call] = core.writes();
    expect(call).toMatchObject({ method: "POST", path: "/api/v1/addons" });
    expect(call.body).toBe(zip);
    expect(closed).toHaveBeenCalledOnce();
    expect(installed).toHaveBeenCalledExactlyOnceWith(
      t("shell.addons.updated", { name: "demo.name", version: "1.1.0", previous: "1.0.0" }),
    );
  });

  it("zweimal auslösen ergibt eine Anfrage, auch nach „Abbrechen“ und erneutem Öffnen", async () => {
    const result = { addon: addonInfo("demo"), previousVersion: null };
    const release = hold(core, "POST /api/v1/addons", result);
    const dialog = await open();
    await choose(dialog, zip);
    await accept(dialog);
    await twice(() => installButton(dialog).click());
    expect(core.writes()).toHaveLength(1);
    await click(button(dialog, t("shell.cancel")));
    await choose(dialog, zip);
    await accept(dialog);
    expect(installButton(dialog).hasAttribute("disabled")).toBe(true);
    await click(installButton(dialog));
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(dialog.busy).toBe(false);
  });

  it("zeigt einen Fehler im Dialog, Datei und Haken bleiben", async () => {
    core.answer("POST /api/v1/addons", new ApiFailure(422, "manifest-missing"));
    const dialog = await open();
    const closed = vi.fn();
    dialog.addEventListener("voltgate-close", closed);
    await choose(dialog, zip);
    await accept(dialog);
    await click(installButton(dialog));
    expect(alertText(dialog)).toBe(coreError("manifest-missing"));
    expect(closed).not.toHaveBeenCalled();
    expect(installButton(dialog).hasAttribute("disabled")).toBe(false);
  });
});
