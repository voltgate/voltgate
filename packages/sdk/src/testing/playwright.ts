// Playwright-Helfer für E2E-Tests in Addon-Repos: voltgate (Core aus @voltgate/cli) mit dem eigenen Addon
// und dem Simulator starten, als Admin `admin` (oder einen angelegten User) anmelden, über die API
// einrichten, wieder stoppen. Braucht @voltgate/cli und @playwright/test.
import type { Page } from "@playwright/test";
import { voltgateApi, type VoltgateApi } from "./playwright-api.js";

export {
  voltgateApi,
  type NewAsset,
  type NewDevice,
  type NewHouse,
  type NewUser,
  type VoltgateApi,
} from "./playwright-api.js";

/** Einstellungen des Cores nur für Tests (in Produktion wirkungslos) */
export interface VoltgateTestSettings {
  /** Zeitraffer, z. B. 60: 1 s echte Zeit = 1 min Core-Zeit */
  timeScale?: number;
  /** Startzeit der Uhr (ISO 8601) */
  startTime?: string;
  /** mDNS-Treffer aus einer JSON-Datei `{ services: [{ name, type, host, addresses, port, txt }] }` */
  mdnsFile?: string;
  /**
   * Ohne Internet (Standard true): Katalog und Releases auf einer geschlossenen lokalen Adresse,
   * Adresssuche und Karte aus. `false` nutzt die echten Dienste wie `voltgate-addon dev`.
   */
  offline?: boolean;
}

export interface VoltgateWithAddonOptions extends VoltgateTestSettings {
  /** Ordner mit voltgate-addon.json (wird gebaut und als `local` installiert) */
  addonDir: string;
  /** Weitere Addon-Ordner, vorher gebaut, installiert und aktiviert */
  addonDirs?: string[];
  /** Simulator mit Standardanlage, Standard true */
  simulator?: boolean;
  /** Standard: freier Port */
  port?: number;
  password?: string;
  /** Zeilen des Core-Logs (logfmt), z. B. zum Anhängen an den Testbericht */
  onLine?: (line: string) => void;
}

export interface StartedVoltgate {
  url: string;
  /** Anmeldename des Admins (`admin`) */
  loginName: string;
  password: string;
  /** Installierte Version des Addons, z. B. `1.0.0-dev.1` */
  version: string;
  /** Meldet die Seite als Admin an (Cookie im Kontext der Seite) und öffnet `hash`, z. B. `#/addons` */
  login(page: Page, hash?: string): Promise<void>;
  /** REST-API im Namen der (angemeldeten) Seite */
  api(page: Page): VoltgateApi;
  stop(): Promise<void>;
}

/** Ausschnitt der Programmierschnittstelle von @voltgate/cli (ohne Typabhängigkeit vom Paket) */
interface CliModule {
  startDev(
    options: VoltgateTestSettings & {
      dir: string;
      addonDirs?: string[];
      port?: number;
      simulator?: boolean;
      password?: string;
      onLine?: (line: string) => void;
    },
  ): Promise<{
    url: string;
    login: string;
    password: string;
    version: string;
    stop(): Promise<void>;
  }>;
}

const CLI_PACKAGE = "@voltgate/cli";

export async function startVoltgateWithAddon(
  options: VoltgateWithAddonOptions,
): Promise<StartedVoltgate> {
  const cli = (await import(CLI_PACKAGE)) as CliModule;
  const session = await cli.startDev({
    ...options,
    offline: options.offline ?? true,
    dir: options.addonDir,
    port: options.port ?? 0,
  });
  const { url, password, version } = session;
  return {
    ...{ url, loginName: session.login, password, version },
    login: (page, hash = "#/") => loginPage(page, url, session.login, password, hash),
    api: (page) => voltgateApi(page, session.url),
    stop: () => session.stop(),
  };
}

/** Anmeldung über die API mit dem Cookie-Speicher der Seite, dann die Seite öffnen */
export async function loginPage(
  page: Page,
  url: string,
  login: string,
  password: string,
  hash = "#/",
) {
  const response = await page.request.post(`${url}/api/v1/auth/login`, {
    data: { login, password },
    headers: { origin: url },
  });
  if (!response.ok())
    throw new Error(`Login failed: ${response.status()} ${await response.text()}`);
  await page.goto(`${url}/${hash}`);
}
