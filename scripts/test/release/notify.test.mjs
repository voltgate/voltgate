import { describe, expect, it } from "vitest";
import { notify } from "../../lib/release/notify.mjs";
import { fail, fakeExec } from "./helpers.mjs";

function setup({ platform, isTTY = true, osascript = () => "" }) {
  const written = [];
  const lines = [];
  const exec = fakeExec({ osascript });
  const out = { isTTY, write: (text) => written.push(text) };
  const list = { sink: { line: (text) => lines.push(text) } };
  return { exec, written, lines, deps: { exec, out, platform, list } };
}

describe("notify", () => {
  it("ruft auf macOS osascript mit dem Text als Argument auf und gibt den Signalton", async () => {
    const { exec, written, deps } = setup({ platform: "darwin" });
    const text = '0.27.0 "bereit"';
    await notify(deps, text);
    expect(written).toEqual(["\x07"]);
    const [{ args }] = exec.calls;
    expect(args.slice(-2)).toEqual([text, "voltgate release"]);
    expect(args.slice(0, -2).join("\n")).not.toContain("0.27.0");
  });

  it("gibt auf anderen Systemen nur den Signalton, ohne Terminal gar nichts", async () => {
    const linux = setup({ platform: "linux" });
    await notify(linux.deps, "x");
    expect(linux.written).toEqual(["\x07"]);
    expect(linux.exec.calls).toEqual([]);
    const ci = setup({ platform: "linux", isTTY: false });
    await notify(ci.deps, "x");
    expect(ci.written).toEqual([]);
  });

  it("schreibt eine gescheiterte Mitteilung ins Log und bricht nicht ab", async () => {
    const { lines, deps } = setup({ platform: "darwin", osascript: () => fail("nicht erlaubt") });
    await notify(deps, "x");
    expect(lines).toEqual([expect.stringContaining("nicht erlaubt")]);
  });
});
