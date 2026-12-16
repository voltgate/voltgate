// Typen für scripts/pack-packages.mjs (E2E-Test create-addon)
export const PACKAGES: string[];
export interface PackedPackage {
  name: string;
  /** Pfad des Tarballs */
  file: string;
  /** Pfade im Tarball */
  files: string[];
}
export function withoutSource(value: unknown): unknown;
export function publishManifest(
  pkg: object,
  versions: Record<string, string>,
): Record<string, unknown>;
export function selectPackages(only?: string[]): string[];
export function packPackages(options?: {
  out?: string;
  dryRun?: boolean;
  /** Ordnernamen unter packages/ (z. B. `sdk`, `cli`, `ui`) */
  only?: string[];
}): Promise<PackedPackage[]>;
