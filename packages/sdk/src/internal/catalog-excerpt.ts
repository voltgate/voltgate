// Auszug eines Addon-Pakets für den Katalog-Index: Manifest-Felder für Suche, Plan und Dialog
// „Gerät hinzufügen“ sowie Texte de/en (Addon und Gerätetypen). Genutzt von voltgate-catalog und
// dem Fake-Katalog der Tests; ohne Node und ohne ZIP-Bibliothek (Dateien kommen entpackt).
import {
  CATALOG_DESCRIPTION_MAX,
  CATALOG_NAME_MAX,
  type CatalogDeviceText,
  type CatalogDeviceType,
  type CatalogManifest,
  type CatalogTexts,
} from "../schema/catalog.js";
import type { AddonManifest, DeviceTypeDef } from "../schema/manifest.js";
import { flattenMessages, type Messages } from "./i18n.js";
import { splitMdnsTypes } from "./mdns-types.js";
import { REQUIRED_LOCALES } from "./package-files.js";
import { splitPermissions } from "./permissions.js";

/** Gerätetyp ohne Namen in einer Sprache (Befund `W102` im Katalog) */
export interface MissingDeviceText {
  type: string;
  lang: string;
}

export interface CatalogExcerpt {
  manifest: CatalogManifest;
  missingTexts: MissingDeviceText[];
}

/** Auszug aus Manifest und Dateien des Pakets (Pfad → Inhalt) */
export function catalogExcerpt(
  manifest: AddonManifest,
  files: Record<string, Uint8Array>,
): CatalogExcerpt {
  const messages = ownMessages(manifest, files);
  return {
    manifest: {
      ...manifestFields(manifest),
      texts: textsOf(manifest, messages),
      ...deviceFields(manifest),
    },
    missingTexts: missingTexts(manifest, messages),
  };
}

type CatalogBase = Omit<CatalogManifest, "texts" | "devices" | "discovery">;

function manifestFields(manifest: AddonManifest): CatalogBase {
  const { permissions, extraPermissions } = splitPermissions(manifest.permissions ?? {});
  return {
    name: manifest.name,
    description: manifest.description,
    categories: manifest.categories,
    dependencies: manifest.dependencies ?? {},
    permissions,
    ...(Object.keys(extraPermissions).length > 0 ? { extraPermissions } : {}),
    engines: { voltgate: manifest.engines.voltgate },
    locales: manifest.locales ?? [],
  };
}

/** `devices` und `discovery.mdns`/`extraMdns`, jeweils nur, wenn vorhanden */
function deviceFields(manifest: AddonManifest): Pick<CatalogManifest, "devices" | "discovery"> {
  const devices = (manifest.devices ?? []).map(deviceExcerpt);
  const discovery = discoveryExcerpt(manifest.discovery?.mdns ?? []);
  return {
    ...(devices.length > 0 ? { devices } : {}),
    ...(discovery ? { discovery } : {}),
  };
}

/** Typen der alten Form unter `mdns`, die übrigen unter `extraMdns`; leere Listen fallen weg */
function discoveryExcerpt(types: string[]): CatalogManifest["discovery"] {
  const { mdns, extraMdns } = splitMdnsTypes(types);
  if (mdns.length === 0 && extraMdns.length === 0) return undefined;
  return {
    ...(mdns.length > 0 ? { mdns } : {}),
    ...(extraMdns.length > 0 ? { extraMdns } : {}),
  };
}

function deviceExcerpt(device: DeviceTypeDef): CatalogDeviceType {
  return {
    type: device.type,
    name: device.name,
    ...(device.description ? { description: device.description } : {}),
    ...(device.recommended !== undefined ? { recommended: device.recommended } : {}),
    provides: device.provides,
  };
}

/** Eigene Texte je Pflichtsprache (`i18n/<lang>.json`), flach mit Namensraum */
function ownMessages(
  manifest: AddonManifest,
  files: Record<string, Uint8Array>,
): Map<string, Messages> {
  const messages = new Map<string, Messages>();
  for (const lang of REQUIRED_LOCALES) {
    const raw = files[`i18n/${lang}.json`];
    if (!raw) continue;
    const parsed: unknown = JSON.parse(new TextDecoder().decode(raw));
    messages.set(lang, flattenMessages(parsed, manifest.id));
  }
  return messages;
}

/** Ohne eigene Texte (Sprachpaket) gilt die Id als englischer Name */
function textsOf(manifest: AddonManifest, messages: Map<string, Messages>): CatalogTexts {
  const texts: CatalogTexts = {};
  for (const [lang, flat] of messages) {
    const devices = deviceTexts(manifest, flat);
    texts[lang] = {
      name: (flat[manifest.name] ?? manifest.id).slice(0, CATALOG_NAME_MAX),
      description: (flat[manifest.description] ?? "").slice(0, CATALOG_DESCRIPTION_MAX),
      ...(Object.keys(devices).length > 0 ? { devices } : {}),
    };
  }
  return Object.keys(texts).length > 0 ? texts : { en: { name: manifest.id, description: "" } };
}

/** Gerätetypen mit Namen in dieser Sprache; ohne Namen fehlt der Eintrag */
function deviceTexts(manifest: AddonManifest, flat: Messages): Record<string, CatalogDeviceText> {
  const out: Record<string, CatalogDeviceText> = {};
  for (const device of manifest.devices ?? []) {
    const name = flat[device.name];
    if (name === undefined) continue;
    const description = device.description ? flat[device.description] : undefined;
    out[device.type] = {
      name: name.slice(0, CATALOG_NAME_MAX),
      ...(description !== undefined
        ? { description: description.slice(0, CATALOG_DESCRIPTION_MAX) }
        : {}),
    };
  }
  return out;
}

function missingTexts(
  manifest: AddonManifest,
  messages: Map<string, Messages>,
): MissingDeviceText[] {
  return REQUIRED_LOCALES.flatMap((lang) =>
    (manifest.devices ?? [])
      .filter((device) => messages.get(lang)?.[device.name] === undefined)
      .map((device) => ({ type: device.type, lang })),
  );
}
