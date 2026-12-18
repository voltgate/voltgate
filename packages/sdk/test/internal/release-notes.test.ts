import { describe, expect, it } from "vitest";
import { releaseDate, releaseNotes } from "../../src/internal/index.js";

const ADDON = `# Releases

## 1.1.0 (2026-12-18)

- Nutzt den Standort des Hauses

## 1.0.0 (2026-11-02)

- Erste Version
`;

const CORE = `## 0.9.0 (18.12.2026)

- Wetter

### Für Addon-Autoren

- weather@1

## 0.8.0 (2.12.2026)
`;

describe("releaseNotes", () => {
  it("Abschnitt bis zur nächsten Version, Unterüberschriften bleiben", () => {
    expect(releaseNotes(ADDON, "1.1.0")).toBe("- Nutzt den Standort des Hauses");
    expect(releaseNotes(CORE, "0.9.0")).toBe("- Wetter\n\n### Für Addon-Autoren\n\n- weather@1");
  });

  it("letzter Abschnitt bis zum Ende, fehlender Abschnitt leer", () => {
    expect(releaseNotes(ADDON, "1.0.0")).toBe("- Erste Version");
    expect(releaseNotes(ADDON, "2.0.0")).toBe("");
    expect(releaseNotes(ADDON, "1.1")).toBe("");
  });
});

describe("releaseDate", () => {
  it("versteht YYYY-MM-DD und DD.MM.YYYY", () => {
    expect(releaseDate(ADDON, "1.1.0")).toBe("2026-12-18");
    expect(releaseDate(CORE, "0.9.0")).toBe("2026-12-18");
    expect(releaseDate(CORE, "0.8.0")).toBe("2026-12-02");
  });

  it("ohne Abschnitt, ohne Klammern oder mit ungültigem Datum null", () => {
    expect(releaseDate(ADDON, "3.0.0")).toBeNull();
    expect(releaseDate("## 1.0.0\n", "1.0.0")).toBeNull();
    expect(releaseDate("## 1.0.0 (bald)\n", "1.0.0")).toBeNull();
    expect(releaseDate("## 1.0.0 (2026-02-31)\n", "1.0.0")).toBeNull();
  });
});
