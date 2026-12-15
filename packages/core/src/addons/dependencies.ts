// Prüfung von `engines.voltgate` und `dependencies` beim Installieren, Aktivieren, Deaktivieren und Löschen
import { satisfies } from "@voltgate/sdk/internal";
import type { AddonManifest } from "@voltgate/sdk/schema";
import { API_VERSION } from "../version.js";
import { AddonError } from "./errors.js";

interface Known {
  manifest: AddonManifest;
  enabled: boolean;
}

/** Das Addon muss zur Plattform-API passen */
export function assertEngine(manifest: AddonManifest, api = API_VERSION): void {
  if (satisfies(api, manifest.engines.voltgate)) return;
  throw new AddonError(
    "engine-incompatible",
    `${manifest.id} requires voltgate API ${manifest.engines.voltgate}, this is ${api}`,
    { id: manifest.id, required: manifest.engines.voltgate, api },
  );
}

/** Aktivieren nur, wenn jede Abhängigkeit installiert, aktiv und in passender Version ist */
export function assertDependenciesActive(manifest: AddonManifest, installed: Known[]): void {
  for (const [dependency, range] of Object.entries(manifest.dependencies ?? {})) {
    const found = installed.find((addon) => addon.manifest.id === dependency);
    const version = found?.manifest.version ?? null;
    if (found?.enabled && version !== null && satisfies(version, range)) continue;
    throw new AddonError(
      "dependency-missing",
      `${manifest.id} needs ${dependency} ${range} (installed: ${version ?? "no"}, active: ${found?.enabled ?? false})`,
      { id: manifest.id, dependency, range, installed: version, enabled: found?.enabled ?? false },
    );
  }
}

/** Deaktivieren und Löschen werden verweigert, solange aktive Addons darauf aufbauen */
export function assertNotInUse(id: string, installed: Known[]): void {
  const dependents = installed
    .filter((addon) => addon.enabled && addon.manifest.id !== id)
    .filter((addon) => Object.hasOwn(addon.manifest.dependencies ?? {}, id))
    .map((addon) => addon.manifest.id);
  if (dependents.length === 0) return;
  throw new AddonError("dependency-in-use", `${id} is used by ${dependents.join(", ")}`, {
    id,
    dependents,
  });
}
