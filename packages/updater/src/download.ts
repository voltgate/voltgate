// Signiertes Release prüfen und .deb mit sha256 aus release.json laden
import {
  HttpError,
  VERSION_PATTERN,
  compareVersions,
  debianToSemver,
  releaseBaseFor,
  type ReleaseAsset,
  type ReleaseManifest,
} from "@voltgate/sdk/internal";
import {
  fetchBytes,
  fetchReleaseOf,
  fetchSignedRelease,
  releasePublicKey,
  verifySha256,
} from "@voltgate/sdk/internal/node";
import type { Run, Target, UpdaterDeps } from "./context.js";

/** Das .deb ist höchstens 50 MB groß; etwas Reserve */
const MAX_DEB_BYTES = 64 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 300_000;

/** Neuestes Release = angeforderte Version, Paket für diese Architektur, neuer als installiert */
export async function checkRelease(run: Run): Promise<Target> {
  const { deps, request } = run;
  const key = releasePublicKey(deps.config.releaseKey);
  const latest = await fetchSignedRelease(deps.config.releaseUrl, key, { fetch: deps.fetch });
  if (latest.version !== request.version) {
    throw new Error(`Angefordert ist ${request.version}, das Release bietet ${latest.version} an`);
  }
  const arch = await deps.system.architecture();
  const installed = debianToSemver(await deps.system.installedVersion());
  deps.logger.info("update started", { id: request.id, version: request.version, installed, arch });
  if (!VERSION_PATTERN.test(installed) || compareVersions(request.version, installed) <= 0) {
    throw new Error(`Installiert ist ${installed}, kein Update auf ${request.version}`);
  }
  const base = releaseBaseFor(deps.config.releaseUrl, request.version);
  return { base, asset: assetFor(latest, arch), installed, arch };
}

export function assetFor(release: ReleaseManifest, arch: string): ReleaseAsset {
  const asset = release.assets.find((candidate) => candidate.arch === arch);
  if (!asset) throw new Error(`Release ${release.version} enthält kein Paket für ${arch}`);
  return asset;
}

/** Lädt das Asset und prüft Größe und sha256 aus dem signierten release.json */
export async function downloadAsset(
  deps: UpdaterDeps,
  base: string,
  asset: ReleaseAsset,
): Promise<Uint8Array> {
  const bytes = await fetchDeb(deps, `${base}/${asset.name}`, asset.name);
  if (bytes.length !== asset.size) {
    throw new Error(`${asset.name} hat ${bytes.length} statt ${asset.size} Bytes`);
  }
  verifySha256(bytes, asset.sha256, asset.name);
  deps.logger.info("update downloaded", { name: asset.name, bytes: bytes.length });
  return bytes;
}

async function fetchDeb(deps: UpdaterDeps, url: string, name: string): Promise<Uint8Array> {
  try {
    return await fetchBytes(url, {
      ...{ fetch: deps.fetch, maxBytes: MAX_DEB_BYTES, timeoutMs: DOWNLOAD_TIMEOUT_MS },
    });
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
    throw new Error(`Download von ${name} fehlgeschlagen: ${err.message}`, { cause: err });
  }
}

/** Paket der installierten Version aus ihrem signierten Release (für den Rollback) */
export async function downloadInstalled(run: Run, target: Target): Promise<Uint8Array> {
  const { deps } = run;
  const key = releasePublicKey(deps.config.releaseKey);
  const { base, release } = await fetchReleaseOf(deps.config.releaseUrl, target.installed, key, {
    fetch: deps.fetch,
  });
  return downloadAsset(deps, base, assetFor(release, target.arch));
}
