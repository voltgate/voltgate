import type { ShadowStatus } from "@voltgate/sdk/schema";
import { loadViewMessages, renderView, viewApiError } from "@voltgate/sdk/testing";
import "@voltgate/ui";
import { describe, expect, it } from "vitest";
import "../src/views/overview.js";

const ADDON = process.cwd().endsWith("addons") ? "view-overview" : "addons/view-overview";
const messages = loadViewMessages(ADDON, "view-overview");
const GUIDE = "https://example.invalid/docs/migration-from-evcc.md";
const SHADOW: ShadowStatus = { dryRun: true, since: 0, days: 9, decisions: 42, guide: GUIDE };
const LIVE = { ts: 0, home: 0, nodes: [] };

function render(dryRun: boolean, api: Record<string, unknown> | (() => unknown)) {
  return renderView(
    "view-overview-page",
    {},
    {
      addon: "view-overview",
      messages,
      api,
      live: { "site.live": LIVE, control: { dryRun, pause: null } },
    },
  );
}

describe("Übersicht im Schattenbetrieb", () => {
  it("zeigt Tage, Entscheidungen und den Link zur Checkliste", async () => {
    const view = await render(true, { "/api/v1/control/shadow": SHADOW });
    const shadow = await view.waitFor(() => view.query('[data-testid="shadow"]'));
    expect(shadow.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Schattenbetrieb seit 9 Tagen · Entscheidungen (24 h): 42 · Checkliste für den Umstieg",
    );
    expect(shadow.querySelector("a")?.getAttribute("href")).toBe(GUIDE);
    view.remove();
  });

  it("zeigt ohne Probelauf weder Banner noch Hinweis", async () => {
    const view = await render(false, { "/api/v1/control/shadow": { ...SHADOW, dryRun: false } });
    await view.update();
    expect(view.query('[data-testid="dry-run-banner"]')).toBeNull();
    view.remove();
  });

  it("meldet einen Fehler beim Laden im Banner", async () => {
    const view = await render(true, () => {
      throw viewApiError(500, "internal", "kaputt");
    });
    const banner = await view.waitFor(() =>
      view.query('[data-testid="dry-run-banner"]')?.textContent?.includes("kaputt"),
    );
    expect(banner).toBe(true);
    view.remove();
  });
});
