// Dateien eines Addon-Pakets gegen das Manifest prüfen (Core bei der Installation, CLI validate)
import type { AddonManifest } from "../schema/manifest.js";
import { HttpError } from "./errors.js";
import { packagePaths } from "./manifest.js";

/** Pflichtsprachen der eigenen Texte (außer bei reinen Sprachpaketen) */
export const REQUIRED_LOCALES = ["de", "en"] as const;

/** Eigene Texte: `i18n/<lang>.json` */
export const OWN_MESSAGES = /^i18n\/([a-z]{2,3}(?:-[A-Z]{2})?)\.json$/;

/** Sprachpaket: `i18n/<lang>/<namespace>.json` */
export const PACK_MESSAGES = /^i18n\/([a-z]{2,3}(?:-[A-Z]{2})?)\/([a-z][a-z0-9-]{1,39})\.json$/;

export interface MissingFile {
  field: string;
  path: string;
}

/** Fehlende Dateien; leer heißt vollständig */
export function missingPackageFiles(
  manifest: AddonManifest,
  files: Iterable<string>,
): MissingFile[] {
  const names = new Set(files);
  const missing = packagePaths(manifest).filter(({ path }) => !names.has(path));
  if (!isPureLocale(manifest)) {
    for (const lang of REQUIRED_LOCALES) {
      const path = `i18n/${lang}.json`;
      if (!names.has(path)) missing.push({ field: "i18n", path });
    }
  }
  for (const lang of manifest.locales ?? []) {
    const hasPack = [...names].some((name) => PACK_MESSAGES.exec(name)?.[1] === lang);
    if (!hasPack) missing.push({ field: "locales", path: `i18n/${lang}/<namespace>.json` });
  }
  return missing;
}

/** Wirft `entry-missing` mit der ersten fehlenden Datei */
export function assertPackageFiles(manifest: AddonManifest, files: Iterable<string>): void {
  const [first] = missingPackageFiles(manifest, files);
  if (!first) return;
  throw new HttpError(422, "entry-missing", `File ${first.path} (${first.field}) is missing`, {
    field: first.field,
    path: first.path,
  });
}

/** Nur Sprachpaket: braucht keine eigenen Texte */
export function isPureLocale(manifest: AddonManifest): boolean {
  return manifest.categories.every((category) => category === "locale");
}
