// Vendor-Tarballs für `npm run release`: SDK, CLI und UI im Addons-Repo, SDK im Katalog erneuern und prüfen
import { existsSync } from "node:fs";
import { join } from "node:path";
import { commitMessage } from "./release-text.mjs";
import { changedFiles, commit, head, subject } from "./git.mjs";
import { assertUntouched } from "./guard.mjs";
import { npmRuns } from "./step.mjs";
import { readVersion } from "./version.mjs";

/** Was ein Vendor-Update ändert; ein `/` am Ende steht für den ganzen Ordner */
export const VENDOR_PATHS = ["vendor/", "package.json", "package-lock.json"];

/** Version von @voltgate/sdk, die npm installiert hat; `null` ohne Installation */
export function vendorVersion(dir) {
  const file = join(dir, "node_modules/@voltgate/sdk/package.json");
  return existsSync(file) ? readVersion(file) : null;
}

/** Je Repo Schritt der Checkliste, Prüfungen (`progress`: Vitest bzw. Playwright) und Commit */
export function vendorRepos({ addonsDir, catalogDir }, version, { skipE2e = false } = {}) {
  return [
    {
      id: "vendor-addons",
      dir: addonsDir,
      progress: true,
      checks: ["lint", "test", ...(skipE2e ? [] : ["e2e"])],
      title: `build: SDK, CLI und UI ${version}`,
    },
    {
      id: "vendor-catalog",
      dir: catalogDir,
      progress: false,
      checks: ["test", "check"],
      title: `build: @voltgate/sdk ${version}`,
    },
  ];
}

/** Probleme, wenn der Vendor eines Repos nicht der Core-Version entspricht */
export function vendorProblems(dirs, version) {
  return [dirs.addonsDir, dirs.catalogDir]
    .map((dir) => [dir, vendorVersion(dir)])
    .filter(([, found]) => found !== version)
    .map(
      ([dir, found]) =>
        `${dir}: Vendor ${found ?? "fehlt"} statt ${version} (npm run release -- core)`,
    );
}

/**
 * `npm run sdk:pack`, Prüfungen und Commit in einem Repo aus `startState`; setzt `repo.head`.
 * Übersprungen, wenn der Vendor-Commit schon an HEAD steht (`--continue`). Bricht ab, wenn npm danach
 * nicht die Core-Version installiert hat oder nebenher fremde Änderungen entstanden
 */
export async function updateVendor({ exec, list }, repo, version) {
  if (subject(exec, repo.dir) === repo.title) {
    repo.head = head(exec, repo.dir);
    return list.skip(repo.id, "schon committet");
  }
  assertUntouched(exec, repo, repo.base);
  repo.touched = true;
  await packAndCheck(exec, repo, version);
  assertUntouched(exec, repo, repo.base);
  repo.head = commit(exec, repo.dir, commitMessage(repo.title), VENDOR_PATHS);
  repo.touched = false;
}

async function packAndCheck(exec, repo, version) {
  await npmRuns(exec, repo.dir, ["sdk:pack"]);
  const found = vendorVersion(repo.dir);
  if (found !== version) {
    throw new Error(`${repo.dir}: npm hat ${found} statt ${version} installiert`);
  }
  await npmRuns(exec, repo.dir, repo.checks, { progress: repo.progress });
  if (changedFiles(exec, repo.dir).length === 0) {
    throw new Error(`${repo.dir}: sdk:pack änderte nichts`);
  }
}
