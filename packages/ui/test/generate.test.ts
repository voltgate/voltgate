import { describe, expect, it } from "vitest";
import { generatedValue, randomCode, withGenerated } from "../src/generate.js";

/** Liefert die Bytes der Reihe nach, je Aufruf `count` Stück */
function fixedBytes(values: number[]) {
  let index = 0;
  return (count: number) =>
    Uint8Array.from({ length: count }, () => values[index++ % values.length] ?? 0);
}

describe("generate", () => {
  it("Code aus a–z und 0–9 in der verlangten Länge", () => {
    for (let i = 0; i < 20; i++) expect(randomCode(10)).toMatch(/^[a-z0-9]{10}$/);
    expect(randomCode(32)).toHaveLength(32);
  });

  it("verwirft Bytes ab 252, damit jedes Zeichen gleich wahrscheinlich ist", () => {
    // 0 → a, 25 → z, 26 → 0, 35 → 9, 36 → a; 252–255 fallen weg
    expect(randomCode(5, fixedBytes([252, 0, 255, 25, 26, 35, 36]))).toBe("az09a");
  });

  it("Präfix übersetzt, ohne Präfix nur der Code", () => {
    const t = (key: string) => (key === "x.prefix" ? "voltgate-home-" : key);
    expect(generatedValue({ prefix: "x.prefix", length: 8 }, t, fixedBytes([1]))).toBe(
      "voltgate-home-bbbbbbbb",
    );
    expect(generatedValue({ length: 8 }, t, fixedBytes([2]))).toBe("cccccccc");
  });

  it("füllt nur leere Felder mit generate", () => {
    const schema = {
      fields: [
        { type: "string" as const, key: "a", label: "x.a", generate: { length: 8 } },
        { type: "string" as const, key: "b", label: "x.b", generate: { length: 8 } },
        { type: "string" as const, key: "c", label: "x.c" },
      ],
    };
    const values = withGenerated(schema, { b: "gesetzt", c: null }, (key) => key);
    expect(values.a).toMatch(/^[a-z0-9]{8}$/);
    expect(values).toMatchObject({ b: "gesetzt", c: null });
  });
});
