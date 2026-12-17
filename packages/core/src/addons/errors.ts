// Fehler rund um Addons mit stabilem Code; der HTTP-Status folgt aus dem Code
import { HttpError } from "@voltgate/sdk/internal";

export type AddonErrorCode =
  | "not-found"
  | "zip-invalid"
  | "zip-slip"
  | "too-large"
  | "too-many-files"
  | "manifest-missing"
  | "manifest-invalid"
  | "entry-missing"
  | "engine-incompatible"
  | "downgrade"
  | "dependency-missing"
  | "dependency-in-use"
  | "confirm-required"
  | "settings-invalid"
  | "upload-not-permitted"
  | "unsupported-media-type"
  | "addon-not-running"
  | "platform-unsupported"
  | "catalog-not-found"
  | "catalog-exists"
  | "catalog-official"
  | "catalog-key-invalid"
  | "catalog-invalid"
  | "not-in-catalog"
  | "plan-conflict"
  | "up-to-date"
  | "checksum-mismatch"
  | "package-mismatch"
  | "addon-required";

const STATUS: Partial<Record<AddonErrorCode, number>> = {
  "zip-invalid": 400,
  "not-found": 404,
  "too-large": 413,
  "unsupported-media-type": 415,
  "upload-not-permitted": 403,
  "engine-incompatible": 409,
  downgrade: 409,
  "dependency-missing": 409,
  "dependency-in-use": 409,
  "confirm-required": 409,
  "platform-unsupported": 409,
  "addon-not-running": 503,
  "catalog-not-found": 404,
  "not-in-catalog": 404,
  "catalog-exists": 409,
  "catalog-official": 409,
  "plan-conflict": 409,
  "up-to-date": 409,
  "catalog-invalid": 502,
  "checksum-mismatch": 502,
  "package-mismatch": 502,
  "addon-required": 409,
};

/** Fehler der Addon-Verwaltung; ohne eigenen Status 422 (fachlich ungültig, ADR-033) */
export class AddonError extends HttpError {
  override name = "AddonError";

  constructor(code: AddonErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(STATUS[code] ?? 422, code, message, details);
  }
}

export function addonNotFound(id: string): AddonError {
  return new AddonError("not-found", `Addon ${id} is not installed`, { id });
}
