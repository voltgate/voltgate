// Einstellungen je Browser: Darstellung, Seitenleiste, „Technik“ und die Sprachauswahl
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  loadLocales,
  localeName,
  setSidebarCollapsed,
  setTechnikOpen,
  setTheme,
  sidebarCollapsed,
  technikOpen,
  themeSetting,
} from "../src/preferences.js";
import { fakeCore } from "./fake-core.js";

const shownTheme = () => document.documentElement.dataset.theme;

beforeEach(() => localStorage.clear());
afterEach(() => {
  localStorage.clear();
  applyTheme();
});

describe("Darstellung", () => {
  it("speichert die Wahl, wendet sie an und meldet sie", () => {
    const changed = vi.fn();
    window.addEventListener("voltgate-theme", changed);
    setTheme("dark");
    window.removeEventListener("voltgate-theme", changed);
    expect(shownTheme()).toBe("dark");
    expect(themeSetting()).toBe("dark");
    expect(changed).toHaveBeenCalledOnce();
  });

  it("`auto` entfernt `data-theme`", () => {
    setTheme("light");
    setTheme("auto");
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(themeSetting()).toBe("auto");
  });

  it("nach dem Neuladen gilt die gespeicherte Wahl", () => {
    setTheme("dark");
    delete document.documentElement.dataset.theme;
    applyTheme();
    expect(shownTheme()).toBe("dark");
  });

  it("ohne bzw. mit unbekanntem Wert gilt `auto`", () => {
    expect(themeSetting()).toBe("auto");
    localStorage.setItem("voltgate.theme", "neon");
    expect(themeSetting()).toBe("auto");
  });
});

describe("Seitenleiste und „Technik“", () => {
  it.each([
    ["Seitenleiste eingeklappt", sidebarCollapsed, setSidebarCollapsed],
    ["„Technik“ eingeblendet", technikOpen, setTechnikOpen],
  ])("%s: anfangs aus, gemerkt bis zum Zurücksetzen", (_name, read, write) => {
    expect(read()).toBe(false);
    write(true);
    expect(read()).toBe(true);
    write(false);
    expect(read()).toBe(false);
  });
});

describe("Sprachen", () => {
  it("nennt die Sprachen der Shell und des Cores ohne Doppelte", async () => {
    const core = fakeCore({ "GET /api/v1/i18n": { locales: ["en", "fr", "de", "fr"] } });
    try {
      expect(await loadLocales()).toEqual(["de", "en", "fr"]);
    } finally {
      core.restore();
    }
  });

  it("zeigt den Namen in der Sprache selbst, sonst den Code", () => {
    expect(localeName("fr")).toBe("français");
    expect(localeName("not a locale")).toBe("not a locale");
  });
});
