// Vendor-Tarballs für `npm run ship`: SDK, CLI und UI im Addons-Repo, SDK im Katalog erneuern und prüfen
import { existsSync } from "node:fs";
import { join } from "node:path";
import { commitMessage } from "./release-text.mjs";
import { changedFiles, commit, subject } from "./git.mjs";
import { readVersion } from "./version.mjs";

const VENDOR_PATHS = ["vendor", "package.json", "package-lock.json"];

/** Version von @voltgate/sdk, die npm installiert hat; `null` ohne Installation */
export function vendorVersion(dir) {
  const file = join(dir, "node_modules/@voltgate/sdk/package.json");
  return existsSync(file) ? readVersion(file) : null;
}

/** Was je Repo geprüft und wie committet wird */
export function vendorRepos({ addonsDir, catalogDir }, version, { skipE2e = false } = {}) {
  return [
    {
      dir: addonsDir,
      checks: ["lint", "test", ...(skipE2e ? [] : ["e2e"])],
      title: `build: SDK, CLI und UI ${version}`,
    },
    { dir: catalogDir, checks: ["test", "check"], title: `build: @voltgate/sdk ${version}` },
  ];
}

/** Probleme, wenn der Vendor eines Repos nicht der Core-Version entspricht */
export function vendorProblems(dirs, version) {
  return [dirs.addonsDir, dirs.catalogDir]
    .map((dir) => [dir, vendorVersion(dir)])
    .filter(([, found]) => found !== version)
    .map(([dir, found]) => `${dir}: Vendor ${found ?? "fehlt"} statt ${version} (ship core)`);
}

/**
 * `npm run sdk:pack`, Prüfungen und Commit je Repo; übersprungen, wenn der Vendor-Commit schon an HEAD
 * steht (`--continue`). Bricht ab, wenn npm danach nicht die Core-Version installiert hat
 */
export function updateVendor(deps, dirs, version, options) {
  for (const repo of vendorRepos(dirs, version, options)) {
    if (subject(deps.exec, repo.dir) === repo.title) deps.log(`– ${repo.title} (schon committet)`);
    else vendorRepo(deps, repo, version);
  }
}

/** Ein Repo: sdk:pack, installierte Version, Prüfungen, Commit */
function vendorRepo({ exec, log }, repo, version) {
  exec.run("npm", ["run", "sdk:pack"], { cwd: repo.dir });
  const found = vendorVersion(repo.dir);
  if (found !== version) {
    throw new Error(`${repo.dir}: npm hat ${found} statt ${version} installiert`);
  }
  for (const check of repo.checks) exec.run("npm", ["run", check], { cwd: repo.dir });
  if (changedFiles(exec, repo.dir).length === 0) {
    throw new Error(`${repo.dir}: sdk:pack änderte nichts`);
  }
  commit(exec, repo.dir, commitMessage(repo.title), VENDOR_PATHS);
  log(`✓ Vendor ${repo.dir}: ${repo.title}`);
}
