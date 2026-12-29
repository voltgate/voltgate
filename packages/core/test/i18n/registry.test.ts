import { beforeEach, describe, expect, it } from "vitest";
import { I18nRegistry } from "../../src/i18n/registry.js";

let registry: I18nRegistry;
beforeEach(() => {
  registry = new I18nRegistry();
  registry.add("demo", {
    de: { hello: "Hallo {name}", nested: { deep: "tief" } },
    en: { hello: "Hello {name}", only: "only en" },
  });
});

const frenchPack = [{ lang: "fr", namespace: "demo", messages: { hello: "Bonjour {name}" } }];

describe("I18nRegistry.translate", () => {
  it("fällt von der Sprache über die Basis und en auf den Schlüssel zurück", () => {
    registry.add("swiss", { "de-CH": { bike: "Velo" }, de: { bike: "Rad", car: "Auto" } });
    expect(registry.translate("de-CH", "swiss.bike")).toBe("Velo");
    expect(registry.translate("de-CH", "swiss.car")).toBe("Auto");
    expect(registry.translate("de", "demo.hello", { name: "Ada" })).toBe("Hallo Ada");
    expect(registry.translate("de", "demo.nested.deep")).toBe("tief");
    expect(registry.translate("de", "demo.only")).toBe("only en");
    expect(registry.translate("de", "demo.missing")).toBe("demo.missing");
  });

  it("nimmt Sprachpakete nur, wo eigene Texte fehlen", () => {
    registry.setPacks("pack", [
      ...frenchPack,
      { lang: "de", namespace: "demo", messages: { hello: "Paket", extra: "nur im Paket" } },
    ]);
    expect(registry.translate("fr", "demo.hello", { name: "Ada" })).toBe("Bonjour Ada");
    expect(registry.translate("de", "demo.hello", { name: "Ada" })).toBe("Hallo Ada");
    expect(registry.translate("de", "demo.extra")).toBe("nur im Paket");
    registry.removePacks("pack");
    expect(registry.translate("fr", "demo.hello", { name: "Ada" })).toBe("Hello Ada");
    expect(registry.translate("de", "demo.extra")).toBe("demo.extra");
  });
});

describe("I18nRegistry.dictionary", () => {
  it("führt Namensräume und Sprachpakete zusammen, eigene Texte gehen vor", () => {
    registry.setPacks("pack", [
      { lang: "de", namespace: "demo", messages: { hello: "Paket", extra: "nur im Paket" } },
      { lang: "de", namespace: "other", messages: { title: "Titel" } },
    ]);
    const { messages } = registry.dictionary("de");
    expect(messages).toMatchObject({
      ...{ "demo.hello": "Hallo {name}", "demo.extra": "nur im Paket", "other.title": "Titel" },
      "core.error.not-found": "Nicht gefunden.",
    });
    expect(registry.dictionary("xx").messages).toEqual({});
  });

  it("ändert den etag nur mit den Texten", () => {
    const before = registry.dictionary("de").etag;
    expect(before).toMatch(/^"[\w-]+"$/);
    expect(registry.dictionary("de").etag).toBe(before);
    registry.add("demo", { de: { hello: "Servus {name}" } });
    const changed = registry.dictionary("de").etag;
    expect(changed).not.toBe(before);
    registry.remove("demo");
    expect(registry.dictionary("de").etag).not.toBe(changed);
  });
});

describe("I18nRegistry.locales", () => {
  it("nennt jede Sprache einmal, auch aus Sprachpaketen", () => {
    expect(registry.locales()).toEqual(["de", "en"]);
    registry.setPacks("pack", frenchPack);
    expect(registry.locales()).toEqual(["de", "en", "fr"]);
    registry.removePacks("pack");
    expect(registry.locales()).toEqual(["de", "en"]);
  });
});
