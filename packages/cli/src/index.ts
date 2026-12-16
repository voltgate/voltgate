// Programmierschnittstelle der CLI (Tests, Release-Skripte, `startVoltgateWithAddon` im SDK)
export { buildAddon, readManifest, type BuildOptions } from "./build.js";
export { validateAddon } from "./validate.js";
export {
  packAddon,
  type CatalogEntry,
  type CatalogRelease,
  type PackOptions,
  type PackResult,
} from "./pack.js";
export {
  describeReleases,
  releaseAddons,
  type ReleaseOptions,
  type ReleaseResult,
} from "./release.js";
export { zipDir } from "./zip.js";
export {
  DEV_PASSWORD,
  DEV_PORT,
  devVersion,
  startDev,
  type DevOptions,
  type DevSession,
} from "./dev/session.js";
export type { DevCoreSettings } from "./dev/core-process.js";
