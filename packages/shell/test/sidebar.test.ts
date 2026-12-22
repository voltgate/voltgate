import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TopicHandler } from "../src/ws.js";

// Thema „control“ ohne echten Socket: der Test liefert die Zusammenfassung selbst
const topics = vi.hoisted(() => ({ handlers: new Map<string, (payload: unknown) => void>() }));
vi.mock("../src/ws.js", () => ({
  subscribe: (topic: string, handler: TopicHandler) => {
    topics.handlers.set(topic, handler);
    return () => topics.handlers.delete(topic);
  },
}));

const { isShadowMode } = await import("../src/shell/sidebar.js");
type VoltgateSidebar = import("../src/shell/sidebar.js").VoltgateSidebar;
const { t } = await import("../src/store.js");

async function mount(props: Partial<VoltgateSidebar> = {}) {
  const sidebar = document.createElement("voltgate-sidebar") as VoltgateSidebar;
  Object.assign(sidebar, props);
  document.body.append(sidebar);
  await sidebar.updateComplete;
  return sidebar;
}

const root = (sidebar: HTMLElement) => sidebar.shadowRoot!;

/** Ereignisse der Seitenleiste mitschreiben */
function capture(sidebar: HTMLElement, type: string): unknown[] {
  const details: unknown[] = [];
  sidebar.addEventListener(type, (event) => details.push((event as CustomEvent).detail));
  return details;
}

beforeEach(() => topics.handlers.clear());
afterEach(() => document.body.replaceChildren());

describe("isShadowMode", () => {
  it("nur mit dryRun true", () => {
    expect(isShadowMode({ dryRun: true })).toBe(true);
    expect(isShadowMode({ dryRun: false })).toBe(false);
    expect(isShadowMode(null)).toBe(false);
  });
});

describe("voltgate-sidebar", () => {
  it("ausgeklappt: Einklappen in der Logo-Zeile, keine Uhrzeit", async () => {
    const sidebar = await mount();
    const events = capture(sidebar, "voltgate-sidebar-collapse");
    const collapse = root(sidebar).querySelector<HTMLButtonElement>(
      `.logo button[aria-label="${t("shell.nav.collapse")}"]`,
    )!;
    expect(collapse.getAttribute("aria-expanded")).toBe("true");
    expect(root(sidebar).querySelector('[data-testid="clock"]')).toBeNull();
    collapse.click();
    expect(events).toEqual([{ collapsed: true }]);
  });

  it("Haus-Chip führt zur Übersicht", async () => {
    const sidebar = await mount({ path: "/devices" });
    const chip = root(sidebar).querySelector<HTMLAnchorElement>("a.house")!;
    expect(chip.getAttribute("href")).toBe("#/overview");
    expect(chip.getAttribute("aria-label")).toBe(
      t("shell.house.overview", { name: t("shell.house.chip") }),
    );
  });

  it("eingeklappt: ein Klick auf das Logo klappt aus", async () => {
    const sidebar = await mount({ collapsed: true });
    const events = capture(sidebar, "voltgate-sidebar-collapse");
    const logo = root(sidebar).querySelector<HTMLButtonElement>("button.logo")!;
    expect(logo.getAttribute("aria-label")).toBe(t("shell.nav.expand"));
    expect(logo.getAttribute("aria-expanded")).toBe("false");
    logo.click();
    expect(events).toEqual([{ collapsed: false }]);
    expect(root(sidebar).querySelector(".house")).toBeNull();
  });

  it("Hell/Dunkel als Symbol im Benutzerblock, ohne Abmelden", async () => {
    const sidebar = await mount({ theme: "light", authenticated: true });
    const events = capture(sidebar, "voltgate-theme-set");
    const toggle = root(sidebar).querySelector<HTMLButtonElement>(
      'voltgate-user-block > button[slot="action"]',
    )!;
    expect(toggle.getAttribute("aria-label")).toBe(t("shell.theme.toggle"));
    expect(toggle.querySelector("voltgate-icon")!.getAttribute("name")).toBe("moon");
    toggle.click();
    expect(events).toEqual([{ theme: "dark" }]);
    const block = root(sidebar).querySelector("voltgate-user-block")!;
    await (block as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(block.shadowRoot!.querySelector(`[aria-label="${t("shell.login.logout")}"]`)).toBeNull();
  });

  it("ohne Anmeldung führt „Nicht angemeldet“ zur Anmeldung, ohne eigenen Knopf", async () => {
    const sidebar = await mount();
    const block = root(sidebar).querySelector("voltgate-user-block")!;
    await (block as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const link = block.shadowRoot!.querySelector<HTMLAnchorElement>("a.target")!;
    expect(link.getAttribute("href")).toBe("#/login");
    expect(link.textContent).toContain(t("shell.user.anonymous"));
    expect(block.shadowRoot!.querySelector("voltgate-button")).toBeNull();
  });

  it("Symbol nur im Schattenbetrieb", async () => {
    const sidebar = await mount();
    const mark = () => root(sidebar).querySelector('[data-testid="shadow-mode"]');
    expect(mark()).toBeNull();
    topics.handlers.get("control")!({ dryRun: true });
    await sidebar.updateComplete;
    expect(mark()!.getAttribute("aria-label")).toBe(t("shell.house.shadow"));
    // Der Name des Chips ersetzt den des Symbols: er nennt den Schattenbetrieb mit
    const chip = root(sidebar).querySelector("a.house")!;
    expect(chip.getAttribute("aria-label")).toContain(t("shell.house.shadow"));
    topics.handlers.get("control")!({ dryRun: false });
    await sidebar.updateComplete;
    expect(mark()).toBeNull();
  });

  it("beendet das Abo beim Entfernen", async () => {
    const sidebar = await mount();
    expect(topics.handlers.has("control")).toBe(true);
    sidebar.remove();
    expect(topics.handlers.has("control")).toBe(false);
  });
});
