// Plattform-Update: gemeinsame Formate von Core, Root-Updater und Release-Skript
// (release.json, Anforderung Core → Updater, Status Updater → Core, health.json des Cores)
import { isRecord } from "./errors.js";
import { VERSION_PATTERN } from "./semver.js";
import { PACKAGE_NAME } from "./project.js";

/** Zustandsverzeichnis des Updaters, gehört root (0755); der Dienst darf es nur lesen */
export const UPDATE_STATE_DIR = "/var/lib/voltgate-update";
/** Anforderungsverzeichnis (root:voltgate 1730): der Dienst legt hier nur request.json an */
export const UPDATE_REQUEST_DIR = `${UPDATE_STATE_DIR}/request`;
export const UPDATE_REQUEST_FILE = "request.json";
export const UPDATE_STATUS_FILE = "status.json";
/** Unterordner von `dataDir` (gehört voltgate): health.json und DB-Snapshots */
export const UPDATE_DATA_SUBDIR = "update";
export const HEALTH_FILE = "health.json";
export const RELEASE_FILE = "release.json";
export const INSTALL_DIR = `/opt/${PACKAGE_NAME}`;

export const UPDATE_STATES = [
  "downloading",
  "installing",
  "verifying",
  "done",
  "failed",
  "rolled-back",
] as const;
export type UpdateState = (typeof UPDATE_STATES)[number];

const ERROR_CODE = /^[a-z0-9-]+$/;

export interface UpdateStatus {
  id: string;
  state: UpdateState;
  version: string;
  /** Technische Ursache bei `failed` und `rolled-back` */
  message?: string;
  /** Fehlercode dazu; fehlt bei einem Updater bis 0.26 */
  code?: string;
  details?: Record<string, unknown>;
  /** ISO-Zeitpunkt der letzten Änderung */
  at: string;
}

export interface UpdateRequest {
  /** /^[0-9a-f]{8,32}$/ */
  id: string;
  version: string;
}

export interface ReleaseAsset {
  name: string;
  /** Debian-Architektur (`arm64`, `amd64`) */
  arch: string;
  sha256: string;
  size: number;
}

export interface ReleaseManifest {
  version: string;
  api: string;
  publishedAt: string;
  /** Abschnitt dieser Version aus RELEASES.md (Markdown) */
  notes: string;
  assets: ReleaseAsset[];
}

export interface HealthReport {
  version: string;
  startedAt: string;
  ok: boolean;
}

const ID_PATTERN = /^[0-9a-f]{8,32}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const ASSET_PATTERN = /^[\w.~+-]+\.deb$/;

/** Name des Pakets einer Version und Architektur (Debian schreibt Vorabversionen mit `~`) */
export function debAssetName(version: string, arch: string): string {
  return `${PACKAGE_NAME}_${semverToDebian(version)}_${arch}.deb`;
}

/** semver 1.2.0-rc.1 → Debian 1.2.0~rc.1 (sortiert vor 1.2.0) */
export function semverToDebian(version: string): string {
  return version.replace("-", "~");
}

/** Debian 1.2.0~rc.1 → semver 1.2.0-rc.1 */
export function debianToSemver(version: string): string {
  return version.replace("~", "-");
}

/**
 * Basis-URL der Assets einer bestimmten Version; Release-Tags tragen die Version ohne `v`:
 * `…/releases/latest/download` → `…/releases/download/<v>` (GitHub), `…/latest` → `…/<v>`
 * (serve-release.mjs)
 */
export function releaseBaseFor(releaseUrl: string, version: string): string {
  const base = releaseUrl.replace(/\/+$/, "");
  if (base.endsWith("/latest/download")) {
    return `${base.slice(0, -"/latest/download".length)}/download/${version}`;
  }
  if (base.endsWith("/latest")) return `${base.slice(0, -"/latest".length)}/${version}`;
  throw new Error(`releaseUrl ${releaseUrl} does not end with /latest or /latest/download`);
}

/** Wirft bei ungültigem Inhalt; die Meldung nennt den Inhalt nie (er stammt vom Dienst-User) */
export function parseUpdateRequest(text: string): UpdateRequest {
  const raw = parseObject(text, "request");
  if (typeof raw.id !== "string" || !ID_PATTERN.test(raw.id)) {
    throw new Error("request has no valid id");
  }
  if (typeof raw.version !== "string" || !VERSION_PATTERN.test(raw.version)) {
    throw new Error("request has no valid version");
  }
  return { id: raw.id, version: raw.version };
}

/** null bei unlesbarem oder unvollständigem Inhalt */
export function parseUpdateStatus(text: string): UpdateStatus | null {
  let raw: Record<string, unknown>;
  try {
    raw = parseObject(text, "status");
  } catch {
    return null;
  }
  const { id, state, version, at } = raw;
  if (typeof id !== "string" || typeof version !== "string" || typeof at !== "string") return null;
  if (!UPDATE_STATES.includes(state as UpdateState)) return null;
  return { id, state: state as UpdateState, version, at, ...parseReason(raw) };
}

/** Grund aus status.json; Felder in unerwarteter Form fehlen, der Rest des Status gilt trotzdem */
function parseReason(raw: Record<string, unknown>): Partial<UpdateStatus> {
  const { message, code, details } = raw;
  return {
    ...(typeof message === "string" ? { message } : {}),
    ...(typeof code === "string" && ERROR_CODE.test(code) ? { code } : {}),
    ...(isRecord(details) ? { details } : {}),
  };
}

/** null bei unlesbarem oder unvollständigem Inhalt */
export function parseHealthReport(text: string): HealthReport | null {
  try {
    const raw = parseObject(text, "health.json");
    const { version, startedAt, ok } = raw;
    if (typeof version !== "string" || typeof startedAt !== "string" || typeof ok !== "boolean") {
      return null;
    }
    return { version, startedAt, ok };
  } catch {
    return null;
  }
}

/** Prüft Aufbau und Werte von release.json (nach der Signaturprüfung) */
export function parseReleaseManifest(text: string): ReleaseManifest {
  const raw = parseObject(text, RELEASE_FILE);
  const { version, api, publishedAt, notes, assets } = raw;
  if (typeof version !== "string" || !VERSION_PATTERN.test(version)) {
    throw new Error(`${RELEASE_FILE} has no valid version`);
  }
  if (typeof api !== "string" || typeof publishedAt !== "string" || typeof notes !== "string") {
    throw new Error(`${RELEASE_FILE} lacks api, publishedAt or notes`);
  }
  if (!Array.isArray(assets)) throw new Error(`${RELEASE_FILE} lacks assets`);
  return { version, api, publishedAt, notes, assets: assets.map(parseAsset) };
}

function parseAsset(value: unknown): ReleaseAsset {
  if (!isRecord(value)) throw new Error(`${RELEASE_FILE}: asset is not an object`);
  const { name, arch, sha256, size } = value;
  const valid =
    typeof name === "string" &&
    ASSET_PATTERN.test(name) &&
    typeof arch === "string" &&
    typeof sha256 === "string" &&
    SHA256_PATTERN.test(sha256) &&
    typeof size === "number" &&
    Number.isInteger(size);
  if (!valid) throw new Error(`${RELEASE_FILE}: asset is incomplete or invalid`);
  return { name, arch, sha256, size };
}

function parseObject(text: string, what: string): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`${what} is not JSON`);
  }
  if (!isRecord(raw)) throw new Error(`${what} is not a JSON object`);
  return raw;
}
