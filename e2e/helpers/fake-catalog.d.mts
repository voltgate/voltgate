// Typen für fake-catalog.mjs (E2E-Tests und Core-Tests in TypeScript)
import type { Server } from "node:http";

/** Gerätetyp eines Test-Addons; Texte gleich in de und en */
export interface FixtureDevice {
  type: string;
  /** Name in den Texten (Standard: type); `null` lässt den Text weg */
  title?: string | null;
  /** Hinweis im Dialog (Schlüssel `<id>.typeHint.<type>`) */
  description?: string;
  recommended?: boolean;
  /** Standard: `switch@1` */
  provides?: string[];
}

/** Test-Addon, aus dem ZIP und Index-Eintrag entstehen */
export interface FixtureRelease {
  id: string;
  version: string;
  /** Anzeigename in den Texten de/en (Standard: id) */
  title?: string;
  description?: string;
  channel?: "stable" | "beta";
  tier?: "official" | "community";
  engines?: string;
  dependencies?: Record<string, string>;
  permissions?: Record<string, unknown>;
  categories?: string[];
  locales?: string[];
  /** Weitere Dateien als JSON, z. B. `i18n/fr/core.json` */
  files?: Record<string, unknown>;
  devices?: FixtureDevice[];
  discovery?: { mdns?: string[] };
  /** Überschreibt Felder des Auszugs im Index (Tests für einen unehrlichen Katalog) */
  excerpt?: Record<string, unknown>;
  /** Tag der Aufnahme (`YYYY-MM-DD`) am Eintrag; der Index entsteht am 2026-12-15 */
  added?: string;
  /** Tag der Veröffentlichung des Release (`YYYY-MM-DD`) */
  published?: string;
  /** Release-Hinweise des Release */
  notes?: string;
}

/** Release aus einer fertigen ZIP (Manifest und Texte aus der ZIP) */
export interface ZipRelease {
  zipBytes: Uint8Array;
  excerpt?: Record<string, unknown>;
  added?: string;
  published?: string;
  notes?: string;
  channel?: "stable" | "beta";
  tier?: "official" | "community";
}

export type CatalogRelease = FixtureRelease | ZipRelease;

export const TEST_CATALOG_KEY: string;
export const TEST_CATALOG_PUB: string;
export const THIRD_PARTY_KEY: string;
export const THIRD_PARTY_PUB: string;
export const LOCALE_FR: FixtureRelease;
export const DEMO_RELEASES: FixtureRelease[];

export function manifestOf(r: FixtureRelease): Record<string, unknown>;
export function addonZip(r: FixtureRelease): Uint8Array;
/** ZIP aus `addons/<id>/dist`; wirft mit Hinweis auf den Build, wenn der Ordner fehlt */
export function builtAddonZip(id: string): Uint8Array;
export function catalogFiles(
  base: string,
  releases: CatalogRelease[],
  secretKey: string,
): Map<string, Uint8Array>;
export function tamperIndex(files: Map<string, Uint8Array>, base: string): void;

export class FakeCatalogServer {
  constructor(secretKey?: string);
  readonly server: Server;
  files: Map<string, Uint8Array>;
  base: string;
  readonly url: string;
  start(port?: number): Promise<this>;
  publish(releases: CatalogRelease[]): void;
  tamper(): void;
  close(): Promise<void>;
}
