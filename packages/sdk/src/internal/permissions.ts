// Berechtigungen im Katalog-Auszug: die von Core 0.8.0 unter `permissions`, neuere unter
// `extraPermissions` (→ ADR-011). Hier werden sie aufgeteilt, zusammengeführt und verglichen.
import type {
  CatalogBasePermissions,
  CatalogExtraPermissions,
  CatalogManifest,
} from "../schema/catalog.js";
import type { AddonPermissions } from "../schema/manifest.js";

const BASE_KEYS: readonly string[] = ["network", "history", "upload"];

/** Berechtigungen eines Addons, aufgeteilt in die Felder von 0.8.0 und die übrigen */
export function splitPermissions(permissions: AddonPermissions): {
  permissions: CatalogBasePermissions;
  extraPermissions: CatalogExtraPermissions;
} {
  const base: Record<string, unknown> = {};
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(permissions)) {
    if (value !== undefined) (BASE_KEYS.includes(key) ? base : extra)[key] = value;
  }
  return { permissions: base, extraPermissions: extra };
}

/** Alle Berechtigungen eines Auszugs; unbekannte aus `extraPermissions` fallen weg */
export function permissionsOf(
  manifest: Pick<CatalogManifest, "permissions" | "extraPermissions">,
): AddonPermissions {
  const location = manifest.extraPermissions?.location;
  return { ...manifest.permissions, ...(location === "read" ? { location } : {}) };
}

/** Gleiche Berechtigungen (fehlend und `undefined` gelten gleich) */
export function samePermissions(a: AddonPermissions, b: AddonPermissions): boolean {
  return canonical(a) === canonical(b);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const entries = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
}
