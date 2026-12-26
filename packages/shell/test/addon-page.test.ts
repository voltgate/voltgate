import type { AddonInfo } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it, vi } from "vitest";

// Fortschritt eines Updates in der Karte „Version“ (Texte der Shell in en)
await import("@voltgate/ui");
await import("../src/pages/addons/addon-page.js");
type AddonPage = import("../src/pages/addons/addon-page.js").AddonPage;

const ADDON = {
  ...{ id: "demo", name: "Demo", description: "", version: "1.0.0", update: "1.1.0" },
  ...{ enabled: true, required: false, hasSettings: false, source: "catalog", tier: "community" },
  ...{ channel: "stable", categories: ["device"], permissions: {}, updateNotes: null },
  status: { state: "running", error: null, restarts: 0, nextRetryAt: null },
} as unknown as AddonInfo;

type Answer = (status: number, body: unknown) => void;

/** Update-Anfragen warten auf ihre Antwort, alle übrigen (Texte) bekommen sofort `{}` */
function stubUpdates(): Answer[] {
  const pending: Answer[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    if (!String(url).endsWith("/update")) return Promise.resolve(Response.json({}));
    return new Promise<Response>((resolve) =>
      pending.push((status, body) => resolve(Response.json(body, { status }))),
    );
  });
  return pending;
}

async function mount(): Promise<AddonPage> {
  const page = document.createElement("voltgate-addon-page") as AddonPage;
  page.addon = ADDON;
  document.body.append(page);
  await page.updateComplete;
  return page;
}

const state = (page: AddonPage) =>
  page.shadowRoot!.querySelector<HTMLElement>("[data-testid=addon-update-state]");
const spinning = (page: AddonPage) =>
  state(page)?.querySelector("voltgate-icon")?.hasAttribute("spin");
const updateButton = (page: AddonPage) =>
  [...page.shadowRoot!.querySelectorAll<HTMLElement>("voltgate-button")].find((button) =>
    button.textContent.includes("1.1.0"),
  );

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("voltgate-addon-page: Update", () => {
  it("dreht das Icon während der Installation und meldet danach die Version", async () => {
    const pending = stubUpdates();
    const page = await mount();
    const reload = vi.fn();
    page.addEventListener("voltgate-addons-reload", reload);
    expect(state(page)).toBeNull();
    updateButton(page)!.click();
    await vi.waitFor(() => expect(state(page)?.textContent).toContain("Installing 1.1.0"));
    expect(spinning(page)).toBe(true);
    pending[0](200, { installed: [{ ...ADDON, version: "1.1.0", update: null }] });
    await vi.waitFor(() => expect(state(page)?.textContent).toContain("Updated to 1.1.0."));
    expect(spinning(page)).toBe(false);
    expect(updateButton(page)).toBeUndefined();
    expect(reload).toHaveBeenCalledOnce();
  });

  it("zeigt während der Rückfrage keinen Fortschritt", async () => {
    const pending = stubUpdates();
    const page = await mount();
    updateButton(page)!.click();
    await vi.waitFor(() => expect(state(page)).not.toBeNull());
    pending[0](409, { code: "confirm-required", message: "confirm", details: null });
    await vi.waitFor(() => expect(state(page)).toBeNull());
    expect(pending).toHaveLength(1);
  });

  it("entfernt die Zeile bei einem Fehler und bietet das Update wieder an", async () => {
    const pending = stubUpdates();
    const page = await mount();
    updateButton(page)!.click();
    await vi.waitFor(() => expect(state(page)).not.toBeNull());
    pending[0](502, { code: "checksum-mismatch", message: "broken", details: null });
    await vi.waitFor(() => expect(page.shadowRoot!.querySelector("[role=alert]")).not.toBeNull());
    expect(state(page)).toBeNull();
    expect(updateButton(page)).toBeDefined();
  });
});
