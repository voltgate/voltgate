import { describe, expect, it } from "vitest";
import { flattenMessages, interpolate, localeChain, translate } from "../../src/internal/i18n.js";

const catalog = {
  de: { "core.hello": "Hallo {name}", "core.onlyDe": "nur deutsch" },
  en: { "core.hello": "Hello {name}", "core.onlyEn": "english only" },
};

describe("translate", () => {
  it("nimmt die Benutzersprache und setzt Parameter ein", () => {
    expect(translate(catalog, "de", "core.hello", { name: "Voltgate" })).toBe("Hallo Voltgate");
  });

  it("fällt von de-AT auf de und dann auf en zurück", () => {
    expect(translate(catalog, "de-AT", "core.onlyDe")).toBe("nur deutsch");
    expect(translate(catalog, "de-AT", "core.onlyEn")).toBe("english only");
    expect(translate(catalog, "fr", "core.hello", { name: "x" })).toBe("Hello x");
  });

  it("liefert den Schlüssel, wenn kein Text existiert", () => {
    expect(translate(catalog, "de", "core.missing")).toBe("core.missing");
  });
});

describe("Hilfsfunktionen", () => {
  it("lässt unbekannte Platzhalter stehen", () => {
    expect(interpolate("{a} und {b}", { a: 1 })).toBe("1 und {b}");
  });

  it("bildet die Sprachkette ohne Doppelte", () => {
    expect(localeChain("en")).toEqual(["en"]);
    expect(localeChain("de-CH")).toEqual(["de-CH", "de", "en"]);
  });

  it("macht verschachtelte Texte flach mit Namensraum", () => {
    expect(flattenMessages({ a: { b: "x" }, c: "y", n: 1 }, "core")).toEqual({
      "core.a.b": "x",
      "core.c": "y",
    });
  });
});
