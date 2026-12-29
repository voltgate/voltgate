import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCoreRelease } from "../../lib/release/core.mjs";
import { DEBS, edit, editAndCommit, effects, originMain, setup } from "./core-setup.mjs";
import { CATALOG_KEY, cleanupRepos, git, writeFiles } from "./helpers.mjs";

afterEach(cleanupRepos);

// Jeder Lauf startet Dutzende git-Prozesse; unter Volllast reichen 5 s nicht
describe("runCoreRelease: Schutz und Signatur", { timeout: 30_000 }, () => {
  it.each([
    ["Datei während der Prüfungen", "test", edit, "eigen.txt", "Version, Commit, Tag: "],
    [
      "Commit während der Prüfungen",
      "e2e:run",
      editAndCommit,
      "nebenher",
      "Version, Commit, Tag: ",
    ],
    ["Datei während des Paketbaus", "package", edit, "eigen.txt", "Pakete arm64, amd64: "],
    ["Commit während des Paketbaus", "package", editAndCommit, "nebenher", "Pakete arm64, amd64: "],
  ])("bricht ab: %s", async (_, script, change, detail, message) => {
    const { root, state, options, deps } = setup();
    state.during[script] = () => change(root);
    const before = originMain(root);
    const error = await runCoreRelease(options, deps).catch((err) => err);
    expect(error.message).toContain(message);
    expect(error.message).toContain(detail);
    expect(deps.logs.join("\n")).not.toContain(`git -C ${root} reset --hard`);
    expect(state.release).toBeNull();
    expect(originMain(root)).toBe(before);
    expect(existsSync(join(root, "eigen.txt"))).toBe(true);
    // Das Paket mit der fremden Änderung darf --continue nicht übernehmen
    expect(existsSync(join(root, "dist/releases/0.10.3"))).toBe(false);
  });

  it("schlägt auch bei anderen Fehlern nie vor, fremde Arbeit zu verwerfen", async () => {
    const { root, addonsDir, state, options, deps } = setup({ gh: { failNpm: "test:package" } });
    state.during.package = () => editAndCommit(addonsDir);
    await expect(runCoreRelease(options, deps)).rejects.toThrow("test:package: ");
    deps.logs.length = 0;
    edit(root);
    await expect(runCoreRelease({ ...options, continue: true }, deps)).rejects.toThrow("eigen.txt");
    git(root, "clean", "-fdq", "eigen.txt");
    state.during["test:package"] = () => edit(root);
    state.failGh = "release create";
    await expect(runCoreRelease({ ...options, continue: true }, deps)).rejects.toThrow("Entwurf");
    const out = deps.logs.join("\n");
    expect(out).toContain(`${root}: von Hand, dort liegt eigene Arbeit: eigen.txt`);
    expect(out).not.toContain(`git -C ${root} reset --hard`);
  });

  it("schützt auch die Vendor-Repos vor fremden Änderungen", async () => {
    const { addonsDir, state, options, deps } = setup();
    state.during.package = () => editAndCommit(addonsDir);
    await expect(runCoreRelease(options, deps)).rejects.toThrow("feat: nebenher");
    expect(deps.logs.join("\n")).not.toContain(`git -C ${addonsDir} reset --hard`);
  });

  it("bricht nach der Rückfrage ab, wenn inzwischen ein Commit dazukam oder ein Paket ersetzt wurde", async () => {
    for (const [change, message] of [
      [({ root }) => editAndCommit(root), "feat: nebenher"],
      [({ catalogDir }) => editAndCommit(catalogDir), "feat: nebenher"],
      [
        ({ root }) => writeFiles(root, { [`dist/releases/0.10.3/${DEBS[0]}`]: "neu" }),
        "checksum of",
      ],
    ]) {
      const run = setup({ password: true });
      const before = originMain(run.root);
      run.deps.ask = async () => {
        change(run);
        return "j";
      };
      await expect(runCoreRelease(run.options, run.deps)).rejects.toThrow(message);
      expect(effects(run.exec)).toEqual(["release create"]);
      expect(originMain(run.root)).toBe(before);
    }
  });

  it("bricht vor dem Push ab, wenn während der Passwortabfrage ein anderes Paket entstand", async () => {
    const { root, state, exec, options, deps } = setup({ password: true });
    const before = originMain(root);
    const dir = "dist/releases/0.10.3";
    state.during.minisign = () => {
      const manifest = JSON.parse(readFileSync(join(root, dir, "release.json"), "utf8"));
      const sha256 = createHash("sha256").update("neu").digest("hex");
      Object.assign(manifest.assets[0], { sha256, size: 3 });
      writeFiles(root, { [`${dir}/${DEBS[0]}`]: "neu", [`${dir}/release.json`]: manifest });
    };
    await expect(runCoreRelease(options, deps)).rejects.toThrow(
      "auf GitHub weicht von der Datei ab",
    );
    expect(effects(exec)).toEqual(["release create", "interactive minisign"]);
    expect(originMain(root)).toBe(before);
  });

  it("fragt nach falschem Passwort erneut, höchstens dreimal; ein Signal bricht sofort ab", async () => {
    const asked = (exec) => effects(exec).filter((e) => e === "interactive minisign").length;
    const ok = setup({ password: true, gh: { passwords: [2, 2] } });
    expect(await runCoreRelease(ok.options, ok.deps)).toBe(0);
    expect(asked(ok.exec)).toBe(3);
    for (const [passwords, count] of [
      [[2, 2, 2], 3],
      [[null], 1],
    ]) {
      const bad = setup({ password: true, gh: { passwords } });
      const before = originMain(bad.root);
      await expect(runCoreRelease(bad.options, bad.deps)).rejects.toThrow("Signieren: ");
      expect(asked(bad.exec)).toBe(count);
      expect(originMain(bad.root)).toBe(before);
    }
  });

  it("pusht nicht mit einer Signatur von einem fremden Schlüssel", async () => {
    const { root, state, options, deps } = setup({ password: true, gh: { signKey: CATALOG_KEY } });
    const before = originMain(root);
    await expect(runCoreRelease(options, deps)).rejects.toThrow("Signieren: ");
    expect(originMain(root)).toBe(before);
    expect(state.release.isDraft).toBe(true);
  });
});
