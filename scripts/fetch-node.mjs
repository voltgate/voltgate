// Lädt die gepinnte Node-Runtime (packaging/node-version.json) für linux-arm64 und linux-x64:
// SHASUMS256.txt mit OpenPGP-Signatur (einmal je Lauf, gpgv im lokalen Image aus lib/node-signature.mjs,
// Keyring packaging/node-keys/), dann sha256 des Tarballs, entpackt nur bin/node und LICENSE nach dist/node/<deb-arch>/
// Aufruf: node scripts/fetch-node.mjs [arm64|amd64 ...]
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createSumsVerifier } from "./lib/node-signature.mjs";
import { createExec } from "./lib/release/exec.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const CACHE = join(ROOT, "dist/node-cache");
const KEYRING_DIR = join(ROOT, "packaging/node-keys");
/** Debian-Architektur → Node-Architektur */
const NODE_ARCH = { arm64: "arm64", amd64: "x64" };

const verifiedSums = createSumsVerifier(createExec(), KEYRING_DIR);

export function nodeVersion() {
  return JSON.parse(readFileSync(join(ROOT, "packaging/node-version.json"), "utf8")).version;
}

async function download(url, target) {
  if (existsSync(target)) return;
  const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`${url} antwortet ${res.status}`);
  writeFileSync(`${target}.part`, Buffer.from(await res.arrayBuffer()));
  renameSync(`${target}.part`, target);
}

/** sha256 von `file` aus dem geprüften Inhalt von SHASUMS256.txt */
function expectedSha(sums, file) {
  const line = sums.split("\n").find((l) => l.endsWith(`  ${file}`));
  if (!line) throw new Error(`${file} fehlt in SHASUMS256.txt`);
  return line.split(" ")[0];
}

function verifySha(path, expected) {
  const actual = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (actual !== expected) throw new Error(`sha256 von ${path} passt nicht (${actual})`);
}

/** Entpackt bin/node und LICENSE nach dist/node/<debArch>/; liefert den Ordner */
function extract(tarball, folder, debArch) {
  const out = join(ROOT, "dist/node", debArch);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const members = [`${folder}/bin/node`, `${folder}/LICENSE`];
  execFileSync("tar", ["-xJf", tarball, "-C", out, "--strip-components=1", ...members]);
  return out;
}

/** Signierte Node-Runtime für eine Debian-Architektur; liefert den Ordner mit bin/node und LICENSE */
export async function fetchNode(debArch) {
  const version = nodeVersion();
  const nodeArch = NODE_ARCH[debArch];
  if (!nodeArch) throw new Error(`Unbekannte Architektur ${debArch}`);
  const base = `https://nodejs.org/dist/v${version}`;
  const dir = join(CACHE, `v${version}`);
  mkdirSync(dir, { recursive: true });
  const folder = `node-v${version}-linux-${nodeArch}`;
  const tarball = join(dir, `${folder}.tar.xz`);
  await download(`${base}/SHASUMS256.txt`, join(dir, "SHASUMS256.txt"));
  await download(`${base}/SHASUMS256.txt.sig`, join(dir, "SHASUMS256.txt.sig"));
  const sums = await verifiedSums(dir);
  await download(`${base}/${folder}.tar.xz`, tarball);
  verifySha(tarball, expectedSha(sums, `${folder}.tar.xz`));
  return extract(tarball, folder, debArch);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    for (const arch of process.argv.length > 2 ? process.argv.slice(2) : ["arm64", "amd64"]) {
      process.stdout.write(`Node ${nodeVersion()} (${arch}): ${await fetchNode(arch)}\n`);
    }
  } catch (err) {
    process.stderr.write(`fetch-node fehlgeschlagen: ${err.message}\n`);
    process.exit(1);
  }
}
