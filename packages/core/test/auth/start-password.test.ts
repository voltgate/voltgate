import { describe, expect, it } from "vitest";
import { startPassword, WORDS } from "../../src/auth/start-password.js";

describe("Startpasswort", () => {
  it("Wortliste: 256 eindeutige kurze Wörter ohne Umlaute", () => {
    expect(WORDS).toHaveLength(256);
    expect(new Set(WORDS).size).toBe(256);
    for (const word of WORDS) expect(word).toMatch(/^[a-z]{2,8}$/);
  });

  it("drei Wörter und vier Ziffern", () => {
    expect(startPassword()).toMatch(/^[a-z]+-[a-z]+-[a-z]+-\d{4}$/);
    const fixed = [0, 255, 17, 42];
    expect(startPassword(() => fixed.shift() ?? 0)).toBe(`abend-${WORDS[255]}-${WORDS[17]}-0042`);
  });

  it("nutzt den ganzen Bereich der Wortliste und der Ziffern", () => {
    const calls: [number, number][] = [];
    startPassword((min, max) => (calls.push([min, max]), min));
    expect(calls).toEqual([
      [0, 256],
      [0, 256],
      [0, 256],
      [0, 10_000],
    ]);
  });
});
