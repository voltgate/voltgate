// Baut die Debian-Pakete (arm64, amd64) mit eigener Node-Runtime und das signierte release.json:
//   dist/package-<arch>/opt/voltgate/{node/bin/node, app/, updater/}   (app/ = packages/core/dist)
//   dist/releases/v<version>/{voltgate_<version>_<arch>.deb, release.json, release.json.minisig}
// Signiert wird mit dem minisign-Schlüssel aus VOLTGATE_RELEASE_KEY (Pfad außerhalb des Repos); ohne
// VOLTGATE_RELEASE_KEY mit dem Test-Schlüssel aus packaging/test/fixtures (nur für Tests und lokale Updates).
// Aufruf: node scripts/release.mjs [--skip-build] [--arch arm64,amd64]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { fetchNode } from "./fetch-node.mjs";
import { parseUnencryptedSecretKey, signMinisign } from "./lib/minisign-sign.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const NFPM_IMAGE = "goreleaser/nfpm:v2.49.2";
const MINISIGN_IMAGE =
  "jedisct1/minisign@sha256:7e50f6eed1996662c553b68f550aa4a45ecc519f40fabd8ff2d5eab4b871b3d3";
const TEST_KEY = join(ROOT, "packaging/test/fixtures/test-release.key");
const MAX_DEB_BYTES = 50 * 1024 * 1024;

const log = (line) => process.stdout.write(`${line}\n`);
const run = (command, args, opts = {}) =>
  execFileSync(command, args, { cwd: ROOT, stdio: "inherit", ...opts });

function packageVersion() {
  return JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
}

function build() {
  run("npm", ["run", "build"]);
}

/** dist/package-<arch>/opt/voltgate mit Node, Core (samt Shell, Vendor, Addons) und Updater */
async function stage(arch) {
  const node = await fetchNode(arch);
  const opt = join(ROOT, `dist/package-${arch}/opt/voltgate`);
  rmSync(dirname(dirname(opt)), { recursive: true, force: true });
  mkdirSync(join(opt, "node/bin"), { recursive: true });
  cpSync(join(node, "bin/node"), join(opt, "node/bin/node"));
  // dist/dev-addons (mit Simulator) ist nur für Entwicklung und Tests
  const devAddons = join(ROOT, "packages/core/dist/dev-addons");
  cpSync(join(ROOT, "packages/core/dist"), join(opt, "app"), {
    recursive: true,
    filter: (source) => source !== devAddons && !source.startsWith(`${devAddons}/`),
  });
  mkdirSync(join(opt, "updater"));
  cpSync(join(ROOT, "packages/updater/dist/updater.mjs"), join(opt, "updater/updater.mjs"));
}

/** @voltgate/sdk/internal aus dist; erst nach dem Build vorhanden */
const sdk = () => import("@voltgate/sdk/internal");

/** packaging/nfpm.yaml mit ARCH und VERSION (nfpm ersetzt Variablen nicht in `src`) */
async function nfpmConfig(arch, version) {
  const { semverToDebian } = await sdk();
  const template = readFileSync(join(ROOT, "packaging/nfpm.yaml"), "utf8");
  const config = template
    .replaceAll("${ARCH}", arch)
    .replaceAll("${VERSION}", semverToDebian(version));
  const file = `dist/nfpm-${arch}.yaml`;
  writeFileSync(join(ROOT, file), config);
  return file;
}

/** nfpm im Docker-Image; Dateien gehören dem aufrufenden User */
async function nfpm(arch, version, target) {
  const uid = process.getuid?.() ?? 0;
  const gid = process.getgid?.() ?? 0;
  const config = await nfpmConfig(arch, version);
  const env = [];
  const args = ["pkg", "--packager", "deb", "--config", config, "--target", target];
  run("docker", [
    "run",
    "--rm",
    "--user",
    `${uid}:${gid}`,
    "-v",
    `${ROOT}:/src`,
    "-w",
    "/src",
    ...env,
    NFPM_IMAGE,
    ...args,
  ]);
}

function asset(file, arch) {
  const bytes = readFileSync(file);
  if (bytes.length > MAX_DEB_BYTES) {
    throw new Error(
      `${basename(file)} ist ${bytes.length} Bytes groß (höchstens ${MAX_DEB_BYTES})`,
    );
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { name: basename(file), arch, sha256, size: bytes.length };
}

/** Abschnitt `## <version> (…)` aus RELEASES.md bis zum nächsten `## ` */
export function releaseNotes(markdown, version) {
  const lines = markdown.split("\n");
  const start = lines.findIndex(
    (line) => line.startsWith(`## ${version} `) || line === `## ${version}`,
  );
  if (start < 0) return "";
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join("\n")
    .trim();
}

/** minisign -S: Schlüssel ohne Passwort direkt, sonst das minisign-Tool (lokal oder per Docker) */
function sign(file, version) {
  const keyPath = process.env.VOLTGATE_RELEASE_KEY ?? TEST_KEY;
  if (!process.env.VOLTGATE_RELEASE_KEY)
    log("WARNUNG: VOLTGATE_RELEASE_KEY fehlt, signiert mit dem Test-Schlüssel");
  const keyText = readFileSync(keyPath, "utf8");
  const comment = `voltgate ${version}`;
  if (isUnencrypted(keyText)) {
    writeFileSync(`${file}.minisig`, signMinisign(readFileSync(file), keyText, comment));
    return;
  }
  signWithTool(file, keyPath, comment);
}

function isUnencrypted(keyText) {
  try {
    parseUnencryptedSecretKey(keyText);
    return true;
  } catch {
    return false;
  }
}

function signWithTool(file, keyPath, comment) {
  const args = ["-S", "-s", keyPath, "-t", comment, "-m", file];
  if (hasMinisign()) return run("minisign", args);
  signInDocker(file, resolve(keyPath), comment);
}

/** minisign im Container; `-i` für die Passwortabfrage */
function signInDocker(file, key, comment) {
  const mounts = ["-v", `${dirname(file)}:/rel`, "-v", `${dirname(key)}:/key:ro`];
  const sign = ["-S", "-s", `/key/${basename(key)}`, "-t", comment, "-m", `/rel/${basename(file)}`];
  const docker = ["run", "--rm", "-i", "--platform", "linux/amd64", ...mounts, MINISIGN_IMAGE];
  run("docker", [...docker, ...sign]);
}

function hasMinisign() {
  try {
    execFileSync("minisign", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

async function release(options) {
  const version = packageVersion();
  if (!options["skip-build"]) build();
  const dir = join(ROOT, `dist/releases/v${version}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const assets = [];
  for (const arch of options.arch.split(",")) {
    await stage(arch);
    const target = join(dir, (await sdk()).debAssetName(version, arch));
    await nfpm(arch, version, target.slice(ROOT.length + 1));
    assets.push(asset(target, arch));
    log(`${basename(target)}: ${(statSync(target).size / 1024 / 1024).toFixed(1)} MB`);
  }
  await writeManifest(dir, version, assets);
}

async function writeManifest(dir, version, assets) {
  const { PLATFORM_API_VERSION } = await sdk();
  const notes = existsSync(join(ROOT, "RELEASES.md"))
    ? releaseNotes(readFileSync(join(ROOT, "RELEASES.md"), "utf8"), version)
    : "";
  const manifest = {
    version,
    api: PLATFORM_API_VERSION,
    publishedAt: new Date().toISOString(),
    notes,
    assets,
  };
  const file = join(dir, "release.json");
  writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
  sign(file, version);
  log(`release.json und release.json.minisig in ${dir}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({
      options: {
        "skip-build": { type: "boolean" },
        arch: { type: "string", default: "arm64,amd64" },
      },
    });
    await release(values);
  } catch (err) {
    process.stderr.write(`Release fehlgeschlagen: ${err.message}\n`);
    process.exit(1);
  }
}
