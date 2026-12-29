import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCoreRelease } from "../../lib/release/core.mjs";
import { countNpm, DEBS, effects, originMain, PACKAGE, setup } from "./core-setup.mjs";
import { cleanupRepos, git, writeRelease } from "./helpers.mjs";

afterEach(cleanupRepos);

// Jeder Lauf startet Dutzende git-Prozesse; unter Volllast reichen 5 s nicht
describe("runCoreRelease: Entwurf und --continue", { timeout: 30_000 }, () => {
  it("veröffentlicht nach „N“ nichts und nennt Zurücksetzen, Fortsetzen und Löschen des Entwurfs", async () => {
    const { root, state, options, deps } = setup({ deps: { ask: async () => "n" } });
    const before = git(root, "rev-parse", "origin/main");
    expect(await runCoreRelease(options, deps)).toBe(1);
    expect(state.release.isDraft).toBe(true);
    expect(originMain(root)).toBe(before);
    const out = deps.logs.join("\n");
    expect(out).toContain("gh release delete 0.10.3 --repo voltgate/voltgate --yes");
    expect(out).toContain(`git -C ${root} reset --hard origin/main`);
    expect(out).toContain(`git -C ${root} tag -d 0.10.3`);
    expect(out).toContain("npm run release -- core --continue");
  });

  it.each([
    ["beim Paketbau", { failNpm: "package" }, "Pakete arm64, amd64: ", { package: 2, pack: 2 }],
    ["im Vendor-Schritt", { failNpm: "check" }, "Vendor work: ", { package: 1, pack: 3 }],
    ["beim Entwurf", { failGh: "release create" }, "Entwurf auf GitHub: ", { package: 1, pack: 2 }],
    ["beim Signieren", { passwords: [2, 2, 2] }, "Signieren: ", { package: 1, pack: 2 }],
    [
      "nach dem Push",
      { failGh: "release upload" },
      "Release freischalten: ",
      { package: 1, pack: 2 },
    ],
    [
      "nach dem Freischalten",
      { failGh: "release edit" },
      "freischalten: ",
      { package: 1, pack: 2 },
    ],
  ])("--continue nach Abbruch %s führt zu Ende", async (_, gh, message, count) => {
    const { root, addonsDir, catalogDir, state, exec, options, deps } = setup({
      password: true,
      gh,
    });
    await expect(runCoreRelease(options, deps)).rejects.toThrow(message);
    expect(deps.logs.join("\n")).toContain("Fortsetzen: npm run release -- core --continue");
    expect(await runCoreRelease({ ...options, continue: true }, deps)).toBe(0);
    expect(state.release.isDraft).toBe(false);
    for (const dir of [root, addonsDir, catalogDir]) {
      expect(originMain(dir)).toBe(git(dir, "rev-parse", "HEAD"));
      expect(git(dir, "status", "--porcelain")).toBe("");
    }
    // Der gescheiterte Paketbau zählt mit; sonst wird nichts Erledigtes wiederholt
    expect(countNpm(exec, PACKAGE)).toBe(count.package);
    expect(countNpm(exec, "sdk:pack")).toBe(count.pack);
    expect(countNpm(exec, "build")).toBe(1);
    expect(countNpm(exec, "test:package")).toBe(1);
    expect(effects(exec).filter((e) => e === "release create")).toHaveLength(1);
  });

  it("--continue nach einem fertigen Release endet mit 0 und ändert nichts", async () => {
    const { exec, options, deps } = setup({ password: true });
    expect(await runCoreRelease(options, deps)).toBe(0);
    const before = effects(exec).length;
    expect(await runCoreRelease({ ...options, continue: true }, deps)).toBe(0);
    expect(effects(exec)).toHaveLength(before);
    expect(deps.logs.join("\n")).toContain("(schon veröffentlicht)");
  });

  it("ersetzt abweichende und fehlende .deb im Entwurf, nie in einem veröffentlichten Release", async () => {
    const files = () => new Map([[DEBS[0], Buffer.from("alt")]]);
    const draft = setup({ gh: { release: { isDraft: true, files: files() } } });
    expect(await runCoreRelease(draft.options, draft.deps)).toBe(0);
    expect(draft.state.uploads[0]).toEqual(DEBS);
    const live = setup({ gh: { release: { isDraft: false, files: files() } } });
    await expect(runCoreRelease(live.options, live.deps)).rejects.toThrow(
      `${DEBS[0]} auf GitHub weicht von der Datei ab`,
    );
    expect(live.state.uploads).toEqual([]);
    expect(live.state.release.files.get(DEBS[0]).toString()).toBe("alt");
  });

  it("bricht ab, wenn GitHub nach dem Upload nicht alle Dateien hat", async () => {
    const { options, deps } = setup({ gh: { partialUpload: true } });
    await expect(runCoreRelease(options, deps)).rejects.toThrow(`${DEBS[1]} fehlt auf GitHub`);
  });

  it("nennt vor dem Release-Commit den Neustart statt --continue", async () => {
    const { root, options, deps } = setup({ gh: { failNpm: "test" } });
    const run = runCoreRelease({ ...options, skipE2e: true, vendor: false }, deps);
    await expect(run).rejects.toThrow("Unit-Tests: ");
    const out = deps.logs.join("\n");
    expect(out).toContain("Neu starten: npm run release -- core patch --skip-e2e --no-vendor");
    expect(out).not.toContain("--continue");
    expect(out).not.toContain(`git -C ${root}`);
  });

  it("übernimmt mit --continue kein Paket eines früheren, zurückgesetzten Versuchs", async () => {
    const { root, exec, options, deps } = setup({ gh: { failNpm: "package" } });
    writeRelease(join(root, "dist/releases/0.10.3"), "0.10.3", "- alter Versuch", null);
    await expect(runCoreRelease(options, deps)).rejects.toThrow("Pakete");
    expect(await runCoreRelease({ ...options, continue: true }, deps)).toBe(0);
    expect(countNpm(exec, PACKAGE)).toBe(2);
  });

  it("--continue startet test:package nicht, wenn nur der Release-Commit den Updater änderte", async () => {
    const gh = { failGh: "release create" };
    const { exec, options, deps } = setup({ packagingChanged: false, gh });
    await expect(runCoreRelease(options, deps)).rejects.toThrow("Entwurf auf GitHub: ");
    expect(await runCoreRelease({ ...options, continue: true }, deps)).toBe(0);
    expect(countNpm(exec, "test:package")).toBe(0);
  });

  it("--continue wiederholt ein gescheitertes test:package, ein bestandenes nur mit --package-tests", async () => {
    const gh = { failGh: "release create", failNpm: "test:package" };
    const { exec, options, deps } = setup({ gh });
    await expect(runCoreRelease(options, deps)).rejects.toThrow("test:package: ");
    const resumed = { ...options, continue: true };
    await expect(runCoreRelease(resumed, deps)).rejects.toThrow("Entwurf auf GitHub: ");
    expect(countNpm(exec, "test:package")).toBe(2);
    expect(await runCoreRelease(resumed, deps)).toBe(0);
    expect(countNpm(exec, "test:package")).toBe(2);
    expect(await runCoreRelease({ ...resumed, packageTests: true }, deps)).toBe(0);
    expect(countNpm(exec, "test:package")).toBe(3);
  });
});
