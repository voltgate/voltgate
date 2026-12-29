// Signiertes Release prüfen und .deb mit sha256 aus release.json laden
import {
  VERSION_PATTERN,
  compareVersions,
  debianToSemver,
  errorMessage,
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
import { updateError } from "./errors.js";

/** Das .deb ist höchstens 50 MB groß; etwas Reserve */
const MAX_DEB_BYTES = 64 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 300_000;

/** Neuestes Release = angeforderte Version, Paket für diese Architektur, neuer als installiert */
export async function checkRelease(run: Run): Promise<Target> {
  const { deps, request } = run;
  const key = releasePublicKey(deps.config.releaseKey);
  const latest = await fetchSignedRelease(deps.config.releaseUrl, key, { fetch: deps.fetch });
  if (latest.version !== request.version) {
    const message = `requested ${request.version}, the release offers ${latest.version}`;
    throw updateError("update-outdated", message, { latest: latest.version });
  }
  const arch = await deps.system.architecture();
  const installed = debianToSemver(await deps.system.installedVersion());
  deps.logger.info("update started", { id: request.id, version: request.version, installed, arch });
  if (!VERSION_PATTERN.test(installed) || compareVersions(request.version, installed) <= 0) {
    const message = `installed is ${installed}, ${request.version} is not newer`;
    throw updateError("update-unavailable", message);
  }
  const base = releaseBaseFor(deps.config.releaseUrl, request.version);
  return { base, asset: assetFor(latest, arch), installed, arch };
}

export function assetFor(release: ReleaseManifest, arch: string): ReleaseAsset {
  const asset = release.assets.find((candidate) => candidate.arch === arch);
  if (!asset) {
    const message = `release ${release.version} has no package for ${arch}`;
    throw updateError("update-package-invalid", message);
  }
  return asset;
}

/** Lädt das Asset und prüft Größe und sha256 aus dem signierten release.json */
export async function downloadAsset(
  deps: UpdaterDeps,
  base: string,
  asset: ReleaseAsset,
): Promise<Uint8Array> {
  const bytes = await fetchBytes(`${base}/${asset.name}`, {
    ...{ fetch: deps.fetch, maxBytes: MAX_DEB_BYTES, timeoutMs: DOWNLOAD_TIMEOUT_MS },
  });
  assertMatches(bytes, asset);
  deps.logger.info("update downloaded", { name: asset.name, bytes: bytes.length });
  return bytes;
}

function assertMatches(bytes: Uint8Array, asset: ReleaseAsset): void {
  if (bytes.length !== asset.size) {
    const message = `${asset.name} has ${bytes.length} bytes, expected ${asset.size}`;
    throw updateError("update-package-invalid", message);
  }
  try {
    verifySha256(bytes, asset.sha256, asset.name);
  } catch (err) {
    throw updateError("update-package-invalid", errorMessage(err));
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
