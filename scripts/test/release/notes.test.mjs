import { afterEach, describe, expect, it } from "vitest";
import { addonInfo, candidates, formatDate, stamp, unreleased } from "../../lib/release/notes.mjs";
import { cleanupRepos, tempRepo } from "./helpers.mjs";

afterEach(cleanupRepos);

const RELEASES = `# Releases

## Unveröffentlicht

- Neu: Pläne für den Speicher

### Für Addon-Autoren

- Manifest: \`devices[].assets\`

## 0.10.2 (19.12.2026)

- alt
`;

describe("unreleased", () => {
  it("liefert den Abschnitt bis zur nächsten Version, samt „Für Addon-Autoren“", () => {
    expect(unreleased(RELEASES)).toBe(
      "- Neu: Pläne für den Speicher\n\n### Für Addon-Autoren\n\n- Manifest: `devices[].assets`",
    );
  });

  it("leer bzw. null, wenn der Abschnitt leer ist oder fehlt", () => {
    expect(unreleased("# R\n\n## Unveröffentlicht\n\n## 1.0.0 (x)\n")).toBe("");
    expect(unreleased("# R\n\n## 1.0.0 (x)\n")).toBeNull();
  });
});

describe("stamp", () => {
  const date = new Date(2026, 11, 20, 9, 30);

  it("macht die Version mit deutschem Datum und legt eine neue, leere Überschrift an", () => {
    const out = stamp(RELEASES, "0.11.0", date, "de");
    expect(out).toContain("## Unveröffentlicht\n\n## 0.11.0 (20.12.2026)\n\n- Neu:");
    expect(unreleased(out)).toBe("");
    expect(out).toContain("### Für Addon-Autoren");
  });

  it("schreibt für Addons das ISO-Datum", () => {
    expect(stamp(RELEASES, "2.2.0", date, "iso")).toContain("## 2.2.0 (2026-12-20)");
    expect(formatDate(new Date(2026, 0, 5), "de")).toBe("05.01.2026");
  });

  it("bricht ohne „## Unveröffentlicht“ ab", () => {
    expect(() => stamp("# R\n", "1.0.0", date, "de")).toThrow("fehlt");
  });
});

describe("candidates", () => {
  it("listet Addons mit Hinweisen samt Version", () => {
    const { dir } = tempRepo({
      "addons/lg-ess/voltgate-addon.json": { id: "lg-ess", version: "2.1.0" },
      "addons/lg-ess/RELEASES.md": "# R\n\n## Unveröffentlicht\n\n- Neu\n\n## 2.1.0 (2026-12-19)\n",
      "addons/tibber/voltgate-addon.json": { id: "tibber", version: "2.1.0" },
      "addons/tibber/RELEASES.md": "# R\n\n## Unveröffentlicht\n\n## 2.1.0 (2026-12-19)\n",
      "addons/README.md": "kein Addon\n",
    });
    expect(candidates(dir).map(({ id, version, notes }) => ({ id, version, notes }))).toEqual([
      { id: "lg-ess", version: "2.1.0", notes: "- Neu" },
    ]);
    expect(addonInfo(`${dir}/addons/tibber`, "tibber").notes).toBe("");
  });
});
