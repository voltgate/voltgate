// Prüfungen für `npm run release`: Paket und Signatur lokal, Dateien auf GitHub, ZIPs der Addons
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPOSITORY_URL } from "@voltgate/sdk/internal";
import { fetchBytes, verifyMinisignNode, verifySha256 } from "@voltgate/sdk/internal/node";

/** Grenzen für Downloads: ZIPs der Addons, release.json und der Katalog-Index */
export const DOWNLOAD = { maxBytes: 50 * 1024 * 1024, timeoutMs: 120_000 };

/** release.json und Signatur; entstehen bzw. gelten erst nach der Rückfrage */
export const SIGNED_FILES = ["release.json", "release.json.minisig"];
const LATEST_ATTEMPTS = 5;
const LATEST_DELAY_MS = 2_000;

/** Lädt mit den Grenzen für `npm run release`; `deps.fetch` ersetzt in Tests das Netz */
export const download = (deps, url) => fetchBytes(url, { ...DOWNLOAD, fetch: deps.fetch });

/** Prüft `dist/releases/<version>` ohne Signatur: Version, Hinweise, sha256 und Größe je Paket */
export function verifyReleaseContent(dir, version) {
  const manifest = JSON.parse(readFileSync(join(dir, "release.json"), "utf8"));
  if (manifest.version !== version) throw new Error(`release.json nennt ${manifest.version}`);
  if (!manifest.notes?.trim()) throw new Error("release.json hat keine Release-Hinweise");
  if (!manifest.assets?.length) throw new Error("release.json nennt keine Pakete");
  for (const asset of manifest.assets) {
    const file = join(dir, asset.name);
    verifySha256(readFileSync(file), asset.sha256, asset.name);
    if (statSync(file).size !== asset.size) throw new Error(`${asset.name}: Größe passt nicht`);
  }
}

/** Prüft die Signatur von release.json gegen den offiziellen Schlüssel */
export function verifyReleaseSignature(dir, publicKey) {
  const [data, signature] = SIGNED_FILES.map((name) => readFileSync(join(dir, name)));
  verifyMinisignNode(data, signature.toString("utf8"), publicKey);
}

const localAssets = (dir) => JSON.parse(readFileSync(join(dir, "release.json"), "utf8")).assets;

/** Namen der Pakete laut release.json */
export const packageFiles = (dir) => localAssets(dir).map((asset) => asset.name);

/** Alle Dateien des Releases: release.json, Signatur und die Pakete */
export const releaseFiles = (dir) => [...SIGNED_FILES, ...packageFiles(dir)];

/** sha256 der Pakete laut release.json */
export const packageShas = (dir) => localAssets(dir).map((asset) => asset.sha256);

/** Warum `name` auf GitHub nicht der lokalen Datei entspricht; `null`, wenn der SHA-256 gleich ist */
export function digestMismatch(assets, dir, name) {
  const asset = assets.find((candidate) => candidate.name === name);
  if (!asset) return `${name} fehlt auf GitHub`;
  if (!asset.digest) return `${name}: GitHub nennt keinen SHA-256`;
  const local = createHash("sha256")
    .update(readFileSync(join(dir, name)))
    .digest("hex");
  return asset.digest === `sha256:${local}` ? null : `${name} auf GitHub weicht von der Datei ab`;
}

/** Vergleicht `names` mit den SHA-256, die GitHub für die hochgeladenen Dateien nennt */
export function assertDigests(assets, dir, names) {
  const problems = names.map((name) => digestMismatch(assets, dir, name)).filter(Boolean);
  if (problems.length) throw new Error(problems.join("; "));
}

/**
 * `latest/download` muss genau die lokalen release.json und Signatur liefern (Weg des Self-Updates).
 * Bis zu 5 Versuche, falls GitHub `latest` verzögert umstellt
 */
export async function verifyLatest(deps, dir) {
  for (let attempt = 1; ; attempt += 1) {
    const reason = await latestMismatch(deps, dir).catch((err) => err.message);
    if (reason === null) return;
    if (attempt === LATEST_ATTEMPTS) throw new Error(reason);
    await deps.sleep(LATEST_DELAY_MS);
  }
}

async function latestMismatch(deps, dir) {
  for (const name of SIGNED_FILES) {
    const url = `${REPOSITORY_URL}/releases/latest/download/${name}`;
    const remote = Buffer.from(await download(deps, url));
    if (!remote.equals(readFileSync(join(dir, name)))) {
      return `${url} weicht von der lokalen Datei ab`;
    }
  }
  return null;
}

/** Lädt eine ZIP und prüft ihren sha256 */
export async function verifyZip(deps, url, sha256) {
  verifySha256(await download(deps, url), sha256, url);
}
