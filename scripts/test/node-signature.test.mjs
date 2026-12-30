import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSumsVerifier, GPGV_IMAGE } from "../lib/node-signature.mjs";

const SUMS = "abc  node-v1.0.0-linux-x64.tar.xz\n";
let dir;

/** Nachgebautes Docker: merkt sich Aufrufe; `image` = schon gebaut, `valid` = Signatur gültig */
function fakeDocker({ image = true, valid = true } = {}) {
  const calls = [];
  let built = image;
  return {
    calls,
    names: () => calls.map((call) => call.args[0]),
    ok: (_cmd, args) => (calls.push({ args }), built),
    run: async (_cmd, args, { input }) => {
      calls.push({ args, input });
      built = true;
    },
    capture: (_cmd, args, { input }) => {
      calls.push({ args, input: input.toString() });
      if (!valid) throw new Error("gpgv: BAD signature");
      return "";
    },
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "voltgate-node-signature-"));
  writeFileSync(join(dir, "SHASUMS256.txt"), SUMS);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("createSumsVerifier", () => {
  it("prüft je Lauf nur einmal, auch bei gleichzeitigen Aufrufen", async () => {
    const docker = fakeDocker();
    const verifiedSums = createSumsVerifier(docker, "/keys");
    expect(await Promise.all([verifiedSums(dir), verifiedSums(dir)])).toEqual([SUMS, SUMS]);
    expect(await verifiedSums(dir)).toBe(SUMS);
    expect(docker.names()).toEqual(["image", "run"]);
  });

  it("baut das Image nur, wenn es fehlt", async () => {
    const docker = fakeDocker({ image: false });
    await createSumsVerifier(docker, "/keys")(dir);
    await createSumsVerifier(docker, "/keys")(dir);
    expect(docker.names()).toEqual(["image", "build", "run", "image", "run"]);
    expect(docker.calls[1].args).toContain(GPGV_IMAGE);
    expect(docker.calls[1].input).toContain("gpgv");
  });

  it("liefert den geprüften Inhalt, auch wenn sich die Datei danach ändert", async () => {
    const docker = fakeDocker();
    const verifiedSums = createSumsVerifier(docker, "/keys");
    await verifiedSums(dir);
    writeFileSync(join(dir, "SHASUMS256.txt"), "manipuliert");
    expect(await verifiedSums(dir)).toBe(SUMS);
    expect(docker.calls.at(-1).input).toBe(SUMS);
  });

  it("wirft bei ungültiger Signatur, auch beim zweiten Aufruf", async () => {
    const verifiedSums = createSumsVerifier(fakeDocker({ valid: false }), "/keys");
    await expect(verifiedSums(dir)).rejects.toThrow("BAD signature");
    await expect(verifiedSums(dir)).rejects.toThrow("nicht bestätigt");
  });
});
