// Neuestes Release: signiertes release.json von `releaseUrl` (config.json) bzw. RELEASE_URL,
// geprüft mit `releaseKey` bzw. OFFICIAL_RELEASE_KEY; Cache 1 h, nach einem Fehler 5 min
import type { Clock } from "@voltgate/sdk";
import { HttpError, RELEASE_URL, errorMessage, type ReleaseManifest } from "@voltgate/sdk/internal";
import { fetchSignedRelease, releasePublicKey } from "@voltgate/sdk/internal/node";
import type { CoreLogger } from "../logger.js";

export interface CheckError {
  code: string;
  message: string;
}

export interface ReleaseCheck {
  release: ReleaseManifest | null;
  checkError: CheckError | null;
}

export interface ReleaseCheckerOptions {
  releaseUrl?: string;
  releaseKey?: string;
  clock: Clock;
  logger: CoreLogger;
  fetch?: typeof fetch;
}

const TTL_MS = 3_600_000;
const ERROR_TTL_MS = 300_000;

export class ReleaseChecker {
  private cache: { result: ReleaseCheck; expires: number } | null = null;
  private pending: Promise<ReleaseCheck> | null = null;

  constructor(private readonly opts: ReleaseCheckerOptions) {}

  get releaseUrl(): string {
    return this.opts.releaseUrl ?? RELEASE_URL;
  }

  /** `refresh` umgeht den Cache; gleichzeitige Aufrufe teilen sich einen Abruf */
  check(refresh = false): Promise<ReleaseCheck> {
    const cached = this.cache;
    if (!refresh && cached && this.opts.clock.now() < cached.expires) {
      return Promise.resolve(cached.result);
    }
    this.pending ??= this.load().finally(() => {
      this.pending = null;
    });
    return this.pending;
  }

  private async load(): Promise<ReleaseCheck> {
    try {
      const key = releasePublicKey(this.opts.releaseKey);
      const release = await fetchSignedRelease(this.releaseUrl, key, { fetch: this.opts.fetch });
      this.opts.logger.debug("platform release checked", { latest: release.version });
      return this.store({ release, checkError: null }, TTL_MS);
    } catch (err) {
      const checkError = toCheckError(err);
      this.opts.logger.warn("platform release unavailable", {
        url: this.releaseUrl,
        error: checkError.message,
      });
      return this.store({ release: null, checkError }, ERROR_TTL_MS);
    }
  }

  private store(result: ReleaseCheck, ttlMs: number): ReleaseCheck {
    this.cache = { result, expires: this.opts.clock.now() + ttlMs };
    return result;
  }
}

function toCheckError(err: unknown): CheckError {
  if (err instanceof HttpError) return { code: err.code, message: err.message };
  return { code: "release-unavailable", message: errorMessage(err) };
}
