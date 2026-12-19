// Prüfungen für `npm run ship`: signiertes Paket lokal, veröffentlichte Dateien, ZIPs der Addons
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPOSITORY_URL } from "@voltgate/sdk/internal";
import { fetchBytes, verifyMinisignNode, verifySha256 } from "@voltgate/sdk/internal/node";

/** Grenzen für Downloads: die .deb sind rund 40 MB (höchstens 50 MB, `MAX_DEB_BYTES` in release.mjs) */
export const DOWNLOAD = { maxBytes: 50 * 1024 * 1024, timeoutMs: 120_000 };

const RELEASE_FILES = ["release.json", "release.json.minisig"];

/** Lädt mit den Grenzen für ship; `deps.fetch` ersetzt in Tests das Netz */
export const download = (deps, url) => fetchBytes(url, { ...DOWNLOAD, fetch: deps.fetch });

/** Prüft `dist/releases/<version>`: Signatur, Version, Hinweise, sha256 und Größe je Paket */
export function verifyLocalRelease(dir, version, publicKey) {
  const data = readFileSync(join(dir, "release.json"));
  verifyMinisignNode(data, readFileSync(join(dir, "release.json.minisig"), "utf8"), publicKey);
  const manifest = JSON.parse(data.toString("utf8"));
  if (manifest.version !== version) throw new Error(`release.json nennt ${manifest.version}`);
  if (!manifest.notes?.trim()) throw new Error("release.json hat keine Release-Hinweise");
  for (const asset of manifest.assets) {
    const file = join(dir, asset.name);
    verifySha256(readFileSync(file), asset.sha256, asset.name);
    if (statSync(file).size !== asset.size) throw new Error(`${asset.name}: Größe passt nicht`);
  }
  return manifest;
}

/** Dateien des Releases in `dir`: release.json, Signatur und die Pakete */
export function releaseFiles(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, "release.json"), "utf8"));
  return [...RELEASE_FILES, ...manifest.assets.map((asset) => asset.name)];
}

/**
 * Vergleicht Byte für Byte mit den lokalen Dateien: alle unter `download/<version>`, release.json
 * und Signatur zusätzlich unter `latest/download` (Self-Update)
 */
export async function verifyPublishedRelease(deps, version, dir) {
  const checks = [
    ...releaseFiles(dir).map((name) => [`${REPOSITORY_URL}/releases/download/${version}`, name]),
    ...RELEASE_FILES.map((name) => [`${REPOSITORY_URL}/releases/latest/download`, name]),
  ];
  for (const [base, name] of checks) {
    const remote = await download(deps, `${base}/${name}`);
    if (!Buffer.from(remote).equals(readFileSync(join(dir, name)))) {
      throw new Error(`${base}/${name} weicht von der lokalen Datei ab`);
    }
  }
}

/** Lädt eine ZIP und prüft ihren sha256 */
export async function verifyZip(deps, url, sha256) {
  verifySha256(await download(deps, url), sha256, url);
}
