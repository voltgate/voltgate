import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runCoreRelease } from "../../lib/release/core.mjs";
import { keyId } from "../../lib/release/release-text.mjs";
import {
  DEBS,
  effects,
  npmCalls,
  originMain,
  remoteTagExists,
  sbomOf,
  setup,
  withEarlier,
} from "./core-setup.mjs";
import { cleanupRepos, git, RELEASE_PUB, writeFiles } from "./helpers.mjs";

afterEach(cleanupRepos);

// Jeder Lauf startet Dutzende git-Prozesse; unter Volllast reichen 5 s nicht
describe("runCoreRelease", { timeout: 30_000 }, () => {
  it("bereitet vor, fragt und veröffentlicht Core, Vendor und Katalog", async () => {
    const { root, addonsDir, catalogDir, state, exec, options, deps } = setup();
    expect(await runCoreRelease(options, deps)).toBe(0);
    expect(git(root, "log", "-1", "--format=%B")).toMatch(
      /^0\.10\.3\n\n- Neu: Pläne für den Speicher\n\nSigned-off-by/,
    );
    expect(git(root, "ls-remote", "--tags", "origin", "refs/tags/0.10.3^{}")).toContain(
      git(root, "rev-parse", "HEAD"),
    );
    expect(readFileSync(join(root, "packages/cli/package.json"), "utf8")).toContain(
      '"@voltgate/sdk": "^0.10.3"',
    );
    expect(readFileSync(join(root, "RELEASES.md"), "utf8")).toMatch(
      /## Unveröffentlicht\n\n## 0\.10\.3 \(20\.12\.2026\)\n\n- Neu/,
    );
    expect(JSON.parse(git(root, "show", "HEAD:sbom.json"))).toEqual(sbomOf("0.10.3"));
    expect(git(root, "status", "--porcelain")).toBe("");
    const npm = npmCalls(exec);
    expect(npm.slice(0, 4)).toEqual(["run build", "run lint", "run test", "run e2e:run"]);
    expect(npm.indexOf("run test:package")).toBeGreaterThan(
      npm.indexOf("run package -- --official --unsigned"),
    );
    expect(state.release.isDraft).toBe(false);
    expect([...state.release.files.keys()].sort()).toEqual(
      ["release.json", "release.json.minisig", ...DEBS].sort(),
    );
    expect(state.release.notes).toContain(`signiert (\`${keyId(RELEASE_PUB)}\`)`);
    expect(git(addonsDir, "log", "-1", "--format=%s", "origin/main")).toBe(
      "build: SDK, CLI und UI 0.10.3",
    );
    expect(git(catalogDir, "log", "-1", "--format=%s", "origin/main")).toBe(
      "build: @voltgate/sdk 0.10.3",
    );
    expect(deps.logs.at(-1)).toBe(
      "\nvoltgate 0.10.3 ist veröffentlicht: https://github.com/voltgate/voltgate/releases/tag/0.10.3\n" +
        "Offen: Freigabe des Katalogs unter https://github.com/voltgate/voltgate-catalog/actions/workflows/catalog.yml",
    );
    // `release core` wartet nicht auf den Katalog
    expect(exec.calls.filter((c) => c.cmd === "gh" && c.args[0] === "run")).toEqual([]);
  });

  it("wartet bis zur Rückfrage auf nichts; bis dahin gibt es nur einen Entwurf mit den .deb", async () => {
    const seen = {};
    const run = setup({ password: true });
    run.deps.ask = async () => {
      seen.main = originMain(run.root);
      seen.tag = remoteTagExists(run.root);
      seen.effects = effects(run.exec);
      seen.release = {
        isDraft: run.state.release.isDraft,
        files: [...run.state.release.files.keys()],
      };
      return "j";
    };
    const before = originMain(run.root);
    expect(await runCoreRelease(run.options, run.deps)).toBe(0);
    expect(seen).toEqual({
      main: before,
      tag: false,
      effects: ["release create"],
      release: { isDraft: true, files: DEBS },
    });
    expect(effects(run.exec)).toEqual([
      "release create",
      "interactive minisign",
      "release upload",
      "release edit",
    ]);
    expect(run.state.uploads).toEqual([["release.json", "release.json.minisig"]]);
    expect(run.state.tagAtUpload).toBe(true);
    const edit = run.exec.calls.find((c) => c.args[1] === "edit").args.join(" ");
    const head = git(run.root, "rev-parse", "HEAD");
    expect(edit).toContain(`--tag 0.10.3 --verify-tag --target ${head}`);
    expect(edit).toContain("--draft=false --latest");
  });

  it("teilt mit, wenn die Rückfrage wartet und wenn die Vorbereitung scheitert", async () => {
    const texts = (exec) =>
      exec.calls.filter((c) => c.cmd === "osascript").map((c) => c.args.at(-2));
    const ok = setup({ deps: { platform: "darwin" } });
    await runCoreRelease(ok.options, ok.deps);
    expect(texts(ok.exec)).toEqual(["0.10.3 ist bereit: Rückfrage und Passwort"]);
    const bad = setup({ deps: { platform: "darwin" }, gh: { failNpm: "lint" } });
    await expect(runCoreRelease(bad.options, bad.deps)).rejects.toThrow("Lint: ");
    expect(texts(bad.exec)).toEqual(["0.10.3 fehlgeschlagen: Lint"]);
  });

  it("zeigt vor der Rückfrage Titel und Dateien, aber nicht die Release-Hinweise", async () => {
    const { options, deps } = setup();
    expect(await runCoreRelease(options, deps)).toBe(0);
    const out = deps.logs.join("\n");
    expect(out).toContain("Veröffentlichen:\n  voltgate 0.10.3 (latest)\n    release.json");
    expect(out).not.toContain("Pläne für den Speicher");
  });

  it("nimmt frühere, noch nicht gepushte Commits mit und nennt sie vor der Rückfrage", async () => {
    const { root, addonsDir, options, deps, bases } = withEarlier();
    expect(await runCoreRelease(options, deps)).toBe(0);
    const out = deps.logs.join("\n");
    expect(out).toContain(
      [
        "  dazu frühere, noch nicht gepushte Commits:",
        `    ${basename(root)}`,
        `      ${bases.root} fix(shell): früher`,
        `    ${basename(addonsDir)}`,
        `      ${bases.addons} build: früher`,
      ].join("\n"),
    );
    expect(git(root, "log", "--format=%s", "origin/main", "-2")).toBe("0.10.3\nfix(shell): früher");
    expect(git(addonsDir, "log", "--format=%s", "origin/main", "-2")).toBe(
      "build: SDK, CLI und UI 0.10.3\nbuild: früher",
    );
  });

  it("setzt nach „N“ auf den Ausgangs-Commit zurück, frühere Commits bleiben", async () => {
    const { root, addonsDir, catalogDir, options, deps, bases } = withEarlier({
      deps: { ask: async () => "n" },
    });
    expect(await runCoreRelease(options, deps)).toBe(1);
    const out = deps.logs.join("\n");
    expect(out).toContain(`git -C ${root} reset --hard ${bases.root}`);
    expect(out).toContain(`git -C ${addonsDir} reset --hard ${bases.addons}`);
    expect(out).toContain(`git -C ${catalogDir} reset --hard origin/main`);
    expect(out).not.toContain(`git -C ${root} reset --hard origin/main`);
  });

  it("--continue erkennt den Release-Commit und nennt den Commit davor als Ausgangs-Commit", async () => {
    const { root, addonsDir, options, deps, bases } = withEarlier({
      gh: { failGh: "release edit" },
    });
    await expect(runCoreRelease(options, deps)).rejects.toThrow("Release freischalten: ");
    // Core ist gepusht, das Addons-Repo noch nicht: dort steht der Vendor-Commit über dem früheren
    deps.logs.length = 0;
    expect(await runCoreRelease({ ...options, continue: true, dryRun: true }, deps)).toBe(0);
    const out = deps.logs.join("\n");
    expect(out).not.toContain("fix(shell): früher");
    expect(out).toContain(`  ${basename(addonsDir)}\n    ${bases.addons} build: früher`);
    expect(git(root, "rev-parse", "--short", "HEAD~1")).toBe(bases.root);
  });

  it("--dry-run nennt frühere, noch nicht gepushte Commits", async () => {
    const { root, options, deps, bases } = withEarlier();
    expect(await runCoreRelease({ ...options, dryRun: true }, deps)).toBe(0);
    expect(deps.logs[0]).toContain(
      `dazu frühere, noch nicht gepushte Commits:\n  ${basename(root)}\n    ${bases.root} fix(shell): früher`,
    );
  });

  it.each([
    ["leere Hinweise", { notes: "" }, "„## Unveröffentlicht“ fehlt oder ist leer"],
    ["ohne Schlüssel", { deps: { env: {} } }, "VOLTGATE_RELEASE_KEY fehlt"],
    [
      "fehlender Schlüsseldatei",
      { deps: { env: { VOLTGATE_RELEASE_KEY: "/fehlt/release.key" } } },
      "/fehlt/release.key ist nicht lesbar",
    ],
    ["fehlendem Terminal", { deps: { isTTY: false } }, "Ohne Terminal nur mit --yes"],
    ["ohne gh-Anmeldung", { gh: { authed: false } }, "gh ist nicht angemeldet"],
  ])("bricht bei %s ab, bevor sich etwas ändert", async (_, input, message) => {
    const { root, exec, options, deps } = setup(input);
    const head = git(root, "rev-parse", "HEAD");
    await expect(runCoreRelease(options, deps)).rejects.toThrow(message);
    expect(git(root, "rev-parse", "HEAD")).toBe(head);
    expect(git(root, "status", "--porcelain")).toBe("");
    expect(npmCalls(exec)).toEqual([]);
  });

  it("bricht bei nicht committeten Dateien im Addons-Repo ab", async () => {
    const { addonsDir, options, deps } = setup();
    writeFiles(addonsDir, { "neu.txt": "x\n" });
    await expect(runCoreRelease(options, deps)).rejects.toThrow(
      `${addonsDir}: nicht committet: neu.txt`,
    );
  });

  it("lässt test:package weg, wenn packaging/ und der Updater unverändert sind", async () => {
    const { exec, options, deps } = setup({ packagingChanged: false });
    expect(await runCoreRelease(options, deps)).toBe(0);
    expect(npmCalls(exec)).not.toContain("run test:package");
    expect(deps.logs).toContain(
      "– [8/15] test:package packaging, packages/updater unverändert seit 0.10.2",
    );
  });

  it("--yes ohne Terminal geht nur mit einem Schlüssel ohne Passwort", async () => {
    const ok = setup({ deps: { isTTY: false } });
    expect(await runCoreRelease({ ...ok.options, yes: true }, ok.deps)).toBe(0);
    const bad = setup({ password: true, deps: { isTTY: false } });
    await expect(runCoreRelease({ ...bad.options, yes: true }, bad.deps)).rejects.toThrow(
      "Schlüssel mit Passwort braucht ein Terminal",
    );
    expect(npmCalls(bad.exec)).toEqual([]);
  });

  it("--dry-run ändert nichts und liefert 1 bei verletzter Vorbedingung", async () => {
    const ok = setup();
    expect(await runCoreRelease({ ...ok.options, dryRun: true }, ok.deps)).toBe(0);
    expect(ok.deps.logs[0]).toBe(
      "release core 0.10.2 → 0.10.3\n✓ Vorbedingungen erfüllt\ntest:package: läuft",
    );
    const empty = setup({ notes: "" });
    expect(await runCoreRelease({ ...empty.options, dryRun: true }, empty.deps)).toBe(1);
    for (const { root, exec } of [ok, empty]) {
      expect(git(root, "status", "--porcelain")).toBe("");
      expect(npmCalls(exec)).toEqual([]);
    }
  });
});
