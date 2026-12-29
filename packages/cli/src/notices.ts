// THIRD_PARTY_NOTICES.md aus den gebündelten Paketen (Eingaben der esbuild-Metafiles unter node_modules)
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const NOTICES_FILE = "THIRD_PARTY_NOTICES.md";

/** Der Trenner nach dem Paket bleibt stehen: Mit ihm beginnt der Treffer eines verschachtelten Pakets */
const PACKAGE_IN_PATH = /(?:^|[\\/])node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)(?=[\\/])/g;
const LICENSE_FILE = /^(licen[cs]e|copying)(\.(md|txt))?$/i;

interface BundledPackage {
  name: string;
  version: string;
  license: string;
  text: string | null;
}

/** Paketordner unter node_modules zu den Eingaben (relativ zu `cwd`); das innerste zählt */
export function packageRoots(inputs: Iterable<string>, cwd: string): string[] {
  const roots = new Set<string>();
  for (const input of inputs) {
    const matches = [...input.matchAll(PACKAGE_IN_PATH)];
    const last = matches.at(-1);
    if (!last) continue;
    roots.add(resolve(cwd, input.slice(0, (last.index ?? 0) + last[0].length)));
  }
  return [...roots].sort();
}

async function readPackage(root: string): Promise<BundledPackage | null> {
  const path = join(root, "package.json");
  if (!existsSync(path)) return null;
  const pkg = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
  const license = typeof pkg.license === "string" ? pkg.license : "see package";
  const file = (await readdir(root)).find((name) => LICENSE_FILE.test(name));
  const text = file ? (await readFile(join(root, file), "utf8")).trim() : null;
  return { name: String(pkg.name), version: String(pkg.version), license, text };
}

/** Markdown mit Name, Version, Lizenz und Lizenztext je Paket; null ohne Fremdpakete */
export async function thirdPartyNotices(
  addonId: string,
  inputs: Iterable<string>,
  cwd = process.cwd(),
): Promise<string | null> {
  const packages = (await Promise.all(packageRoots(inputs, cwd).map(readPackage))).filter(
    (pkg): pkg is BundledPackage => pkg !== null,
  );
  if (packages.length === 0) return null;
  const sections = packages.map(
    (pkg) =>
      `## ${pkg.name} ${pkg.version} (${pkg.license})\n\n${pkg.text ?? "No license file in the package."}\n`,
  );
  return [
    `# Third-party notices\n\n${addonId} bundles the following packages.\n`,
    ...sections,
  ].join("\n");
}
