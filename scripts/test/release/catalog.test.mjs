import { CATALOG_URL } from "@voltgate/sdk/internal";
import { afterEach, describe, expect, it } from "vitest";
import {
  awaitCatalog,
  indexMismatch,
  pushCatalog,
  waitForIndex,
} from "../../lib/release/catalog.mjs";
import {
  cleanupRepos,
  commitAll,
  fail,
  fakeExec,
  fakeFetch,
  git,
  RELEASE_KEY,
  signedIndex,
  tempRepo,
  testDeps,
  writeFiles,
} from "./helpers.mjs";

afterEach(cleanupRepos);

const SINCE = new Date("2026-12-20T10:00:00Z");
const EXPECT = [{ id: "lg-ess", version: "2.2.0", sha256: "a".repeat(64) }];
const entry = (version, sha256 = "a".repeat(64)) => ({
  id: "lg-ess",
  channels: { stable: { version, sha256 } },
});

/** Tabelle für fakeFetch: Index und Signatur, je Aufruf aus `next()` */
function indexTable(next) {
  let current;
  return {
    [CATALOG_URL]: () => {
      current = next();
      return current.data;
    },
    [`${CATALOG_URL}.minisig`]: () => current.sig,
  };
}

describe("indexMismatch", () => {
  it("passt bei neuem Index mit Version und sha256; lädt mit Cache-Buster", async () => {
    const index = signedIndex({ generated: "2026-12-20T10:05:00Z", entries: [entry("2.2.0")] });
    const { fetch, urls } = fakeFetch(indexTable(() => index));
    expect(await indexMismatch(testDeps(null, { fetch }), SINCE, EXPECT)).toBeNull();
    expect(urls.every((url) => /\?t=\d+$/.test(url))).toBe(true);
  });

  it("nennt alten Index und fehlende Version", async () => {
    const old = signedIndex({ generated: "2026-12-20T09:00:00Z", entries: [entry("2.2.0")] });
    const deps = testDeps(null, { fetch: fakeFetch(indexTable(() => old)).fetch });
    expect(await indexMismatch(deps, SINCE, EXPECT)).toMatch(/älter als der Push/);
    const other = signedIndex({ generated: "2026-12-20T10:05:00Z", entries: [entry("2.1.0")] });
    deps.fetch = fakeFetch(indexTable(() => other)).fetch;
    expect(await indexMismatch(deps, SINCE, EXPECT)).toBe("fehlt im Index: lg-ess 2.2.0");
  });

  it("lehnt einen Index mit fremder Signatur ab", async () => {
    const index = signedIndex({ generated: "2026-12-20T10:05:00Z", entries: [] }, RELEASE_KEY);
    const deps = testDeps(null, { fetch: fakeFetch(indexTable(() => index)).fetch });
    await expect(indexMismatch(deps, SINCE, [])).rejects.toThrow();
  });
});

describe("waitForIndex", () => {
  it("fragt alle 20 s, bis der neue Index da ist", async () => {
    const old = signedIndex({ generated: "2026-12-20T09:00:00Z", entries: [] });
    const fresh = signedIndex({ generated: "2026-12-20T10:05:00Z", entries: [entry("2.2.0")] });
    const answers = [old, old, fresh];
    const deps = testDeps(null, { fetch: fakeFetch(indexTable(() => answers.shift())).fetch });
    const start = deps.now();
    await waitForIndex(deps, SINCE, EXPECT);
    expect(deps.now() - start).toBe(40_000);
  });

  it("gibt nach 10 min mit dem letzten Grund auf", async () => {
    const old = signedIndex({ generated: "2026-12-20T09:00:00Z", entries: [] });
    const deps = testDeps(null, { fetch: fakeFetch(indexTable(() => old)).fetch });
    await expect(waitForIndex(deps, SINCE, [])).rejects.toThrow(/nach 10 min.*älter als der Push/);
  });
});

describe("pushCatalog und awaitCatalog", () => {
  function setup(ghHandler) {
    const { dir } = tempRepo({ "addons/lg-ess.yaml": "a\n" });
    writeFiles(dir, { "addons/lg-ess.yaml": "b\n" });
    commitAll(dir, "feat: lg-ess 2.2.0");
    const exec = fakeExec({ gh: ghHandler });
    const fresh = signedIndex({ generated: "2099-01-01T00:00:00Z", entries: [entry("2.2.0")] });
    const { fetch, urls } = fakeFetch(indexTable(() => fresh));
    return { dir, exec, urls, deps: testDeps(exec, { fetch }) };
  }

  const runs = (args) =>
    args[1] === "list" ? JSON.stringify([{ databaseId: 42, url: "https://run/42" }]) : "";

  it("pusht, meldet die Freigabe, wartet auf den Lauf und prüft danach den Index", async () => {
    const { dir, exec, urls, deps } = setup(runs);
    pushCatalog(deps, dir);
    await awaitCatalog(deps, dir, EXPECT);
    expect(git(dir, "rev-parse", "origin/main")).toBe(git(dir, "rev-parse", "HEAD"));
    expect(exec.calls.map((c) => c.args.slice(0, 2).join(" "))).toEqual(["run list", "run watch"]);
    expect(exec.calls[0].args).toEqual(
      expect.arrayContaining(["--commit", git(dir, "rev-parse", "HEAD")]),
    );
    expect(deps.logs).toContain("! Freigabe für signing nötig: https://run/42");
    expect(urls.length).toBeGreaterThan(0);
  });

  it("fragt den Index nicht ab, wenn der Lauf scheitert", async () => {
    const { dir, urls, deps } = setup((args) =>
      args[1] === "watch" ? fail("failed") : runs(args),
    );
    await expect(awaitCatalog(deps, dir, EXPECT)).rejects.toThrow("failed");
    expect(urls).toEqual([]);
  });

  it("pushCatalog pusht nur und wartet nicht", () => {
    const { dir, exec, deps } = setup(runs);
    pushCatalog(deps, dir);
    expect(exec.calls).toEqual([]);
    expect(git(dir, "rev-parse", "origin/main")).toBe(git(dir, "rev-parse", "HEAD"));
  });
});
