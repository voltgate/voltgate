import { describe, expect, it } from "vitest";
import { CAPABILITY_WORDS, detectedWords } from "../../src/internal/capability-words.js";
import { CORE_CAPABILITIES } from "../../src/schema/core-capabilities.js";

describe("detectedWords", () => {
  it("liefert die Wörter in der Reihenfolge der Liste, nicht der Eingabe", () => {
    expect(detectedWords(["meter.power@1", "switch@1"])).toEqual([
      "shell.devices.ability.switch",
      "shell.devices.ability.meter",
    ]);
  });

  it("lässt fremde Capabilities weg", () => {
    expect(detectedWords(["acme.sauna@1", "battery@1"])).toEqual(["shell.devices.ability.battery"]);
    expect(detectedWords(["acme.sauna@1"])).toEqual([]);
  });

  it("kennt nur Core-Capabilities", () => {
    const core = new Set(CORE_CAPABILITIES.map((capability) => capability.id));
    for (const capability of Object.keys(CAPABILITY_WORDS)) expect(core.has(capability)).toBe(true);
  });
});
