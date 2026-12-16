// Projekt-Konstanten an genau einer Stelle; alle URLs werden daraus abgeleitet

/** GitHub-Owner (Platzhalter bis zur Veröffentlichung in Plan 3) */
export const GITHUB_OWNER = "voltgate-pi";

/** Name des Debian-Pakets und des Repos */
export const PACKAGE_NAME = "voltgate";

/** Version der Plattform-API (Semver); `npm run api:update` erhöht beta.N bei jeder API-Änderung */
export const PLATFORM_API_VERSION = "1.0.0-beta.19";

/** Mindestlänge des Admin-Passworts */
export const MIN_PASSWORD_LENGTH = 8;

/** Repository der Plattform */
export const REPOSITORY_URL = `https://github.com/${GITHUB_OWNER}/${PACKAGE_NAME}`;

/** Repository der offiziellen Hersteller- und Dienst-Addons (eigene Versionen und Releases) */
export const ADDONS_REPOSITORY_URL = `https://github.com/${GITHUB_OWNER}/${PACKAGE_NAME}-addons`;

/** Anleitung für den Umstieg von evcc (Checkliste, Schattenbetrieb) */
export const MIGRATION_GUIDE_URL = `${REPOSITORY_URL}/blob/main/docs/migration-from-evcc.md`;

/** Basis-URL der Release-Assets des neuesten Releases (release.json, .minisig, .deb) */
export const RELEASE_URL = `${REPOSITORY_URL}/releases/latest/download`;

/**
 * minisign-Public-Key (Ed25519, Base64) der offiziellen Releases. Leer, bis das Release-Schlüsselpaar
 * erzeugt ist (`minisign -G -E`, privater Schlüssel außerhalb des Repos unter `VOLTGATE_RELEASE_KEY`);
 * bis dahin prüft der Core nur gegen `releaseKey` aus config.json.
 */
export const OFFICIAL_RELEASE_KEY = "";

/** Signierter Index des offiziellen Katalogs */
export const CATALOG_URL = `https://${GITHUB_OWNER}.github.io/${PACKAGE_NAME}-catalog/index.json`;

/**
 * minisign-Public-Key des offiziellen Katalogs. Leer, bis das Katalog-Schlüsselpaar erzeugt ist
 * (`minisign -G`, privater Schlüssel außerhalb der Repos unter `VOLTGATE_CATALOG_KEY`); bis dahin prüft
 * der Core nur gegen `catalogKey` aus config.json.
 */
export const OFFICIAL_CATALOG_KEY = "";
