// Projekt-Konstanten an genau einer Stelle; alle URLs werden daraus abgeleitet

/** GitHub-Owner (Organisation auf GitHub) */
export const GITHUB_OWNER = "voltgate";

/** Name des Debian-Pakets und des Repos */
export const PACKAGE_NAME = "voltgate";

/** Version der Plattform-API (Semver); `npm run api:update` erhöht beta.N bei jeder API-Änderung */
export const PLATFORM_API_VERSION = "1.0.0-beta.20";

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
 * minisign-Public-Key (Ed25519) der offiziellen Releases; der private Schlüssel liegt außerhalb des
 * Repos (`VOLTGATE_RELEASE_KEY` für `npm run package`). `releaseKey` aus config.json ersetzt ihn
 * (Test-Releases, eigene Builds).
 */
export const OFFICIAL_RELEASE_KEY = "RWQ7+YqgJccKb2+qRSB3mUL9W/1UGJocFAgLta2MjwdngZjObRekeqU1";

/** Signierter Index des offiziellen Katalogs */
export const CATALOG_URL = `https://${GITHUB_OWNER}.github.io/${PACKAGE_NAME}-catalog/index.json`;

/**
 * minisign-Public-Key (Ed25519) des offiziellen Katalogs; der private Schlüssel liegt außerhalb der
 * Repos und signiert nur in der Umgebung `signing` von voltgate-catalog. `catalogKey` aus config.json
 * ersetzt ihn (Tests, lokaler Katalog).
 */
export const OFFICIAL_CATALOG_KEY = "RWS1Sf1/8eiEm0QaNbpdLVR7W1P8WVrF+BhmQ/E3FowRBUiGLMDJ9mgr";
