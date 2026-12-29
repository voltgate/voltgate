import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { confirm, discardTyped } from "../../lib/release/prompt.mjs";

describe("confirm", () => {
  const ask = (answer) => async () => answer;

  it("stimmt nur bei j bzw. ja zu", async () => {
    for (const answer of ["j", " JA ", "y"])
      expect(await confirm("?", { isTTY: true, ask: ask(answer) })).toBe(true);
    for (const answer of ["", "n", "jein"])
      expect(await confirm("?", { isTTY: true, ask: ask(answer) })).toBe(false);
  });
});

describe("discardTyped", () => {
  it("verwirft, was vor der Rückfrage getippt wurde, und lässt spätere Eingaben durch", async () => {
    const modes = [];
    const input = Object.assign(new PassThrough(), {
      isTTY: true,
      setRawMode: (mode) => modes.push(mode),
    });
    input.write("j\n");
    await discardTyped(input);
    expect(modes).toEqual([true, false]);
    input.write("n\n");
    expect(input.read().toString()).toBe("n\n");
  });

  it("lässt eine Eingabe ohne Terminal unberührt", async () => {
    const input = new PassThrough();
    input.write("j\n");
    await discardTyped(input);
    expect(input.read().toString()).toBe("j\n");
  });
});
