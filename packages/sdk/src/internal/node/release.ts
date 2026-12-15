// Signiertes release.json laden (Core: verfügbare Version, Updater: Assets mit sha256)
import { createHash } from "node:crypto";
import { HttpError, errorMessage } from "../errors.js";
import { OFFICIAL_RELEASE_KEY } from "../project.js";
import {
  RELEASE_FILE,
  parseReleaseManifest,
  releaseBaseFor,
  type ReleaseManifest,
} from "../platform.js";
import { verifyMinisignNode } from "./minisign.js";

export interface FetchOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}

const MANIFEST_LIMIT = 1024 * 1024;
const TIMEOUT_MS = 15_000;

/** Public Key für Releases: `releaseKey` aus config.json, sonst der offizielle Schlüssel */
export function releasePublicKey(configured?: string): string {
  const key = configured ?? OFFICIAL_RELEASE_KEY;
  if (key === "") {
    throw new HttpError(
      503,
      "release-key-missing",
      "Kein Release-Schlüssel hinterlegt (OFFICIAL_RELEASE_KEY bzw. releaseKey in config.json)",
    );
  }
  return key;
}

/** release.json und release.json.minisig von `baseUrl`; Signatur geprüft, dann Inhalt geprüft */
export async function fetchSignedRelease(
  baseUrl: string,
  publicKey: string,
  opts: FetchOptions = {},
): Promise<ReleaseManifest> {
  const base = baseUrl.replace(/\/+$/, "");
  const limits = { ...opts, maxBytes: MANIFEST_LIMIT };
  const [data, signature] = await Promise.all([
    fetchBytes(`${base}/${RELEASE_FILE}`, limits),
    fetchBytes(`${base}/${RELEASE_FILE}.minisig`, limits),
  ]);
  try {
    verifyMinisignNode(data, new TextDecoder().decode(signature), publicKey);
    return parseReleaseManifest(new TextDecoder().decode(data));
  } catch (err) {
    throw new HttpError(502, "release-invalid", `${RELEASE_FILE} abgelehnt: ${errorMessage(err)}`);
  }
}

/** Release einer bestimmten Version (z. B. das installierte Paket für den Rollback) */
export async function fetchReleaseOf(
  releaseUrl: string,
  version: string,
  publicKey: string,
  opts: FetchOptions = {},
): Promise<{ base: string; release: ReleaseManifest }> {
  const base = releaseBaseFor(releaseUrl, version);
  const release = await fetchSignedRelease(base, publicKey, opts);
  if (release.version !== version) {
    throw new HttpError(502, "release-invalid", `Release ${base} nennt ${release.version}`);
  }
  return { base, release };
}

/** GET mit Zeitlimit und Größenlimit; Fehler als HttpError 502 */
export async function fetchBytes(url: string, opts: FetchOptions = {}): Promise<Uint8Array> {
  let res: Response;
  try {
    const signal = AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS);
    res = await (opts.fetch ?? fetch)(url, { signal, redirect: "follow" });
  } catch (err) {
    throw new HttpError(502, "download-failed", `${url} nicht erreichbar: ${errorMessage(err)}`);
  }
  if (!res.ok) throw new HttpError(502, "download-failed", `${url} antwortet ${res.status}`);
  return readLimited(res, url, opts.maxBytes ?? MANIFEST_LIMIT);
}

async function readLimited(res: Response, url: string, maxBytes: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of res.body ?? []) {
      size += chunk.length;
      if (size > maxBytes) throw new Error(`größer als ${maxBytes} Bytes`);
      chunks.push(chunk);
    }
  } catch (err) {
    await res.body?.cancel().catch(() => undefined);
    throw new HttpError(502, "download-failed", `${url}: ${errorMessage(err)}`);
  }
  return Buffer.concat(chunks);
}

/** Wirft, wenn der sha256 nicht passt */
export function verifySha256(bytes: Uint8Array, expected: string, name: string): void {
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expected) {
    throw new Error(`Prüfsumme von ${name} passt nicht (erwartet ${expected}, erhalten ${actual})`);
  }
}
