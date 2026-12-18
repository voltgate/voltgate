// Gemeinsame Schritte der E2E-Tests: Setup und Anmeldung, Anfragen mit dem Cookie der Seite
import { request, test, type Browser, type Page } from "@playwright/test";
import type { Asset } from "@voltgate/sdk/schema";
import { voltgateApi, type NewAsset } from "@voltgate/sdk/testing/playwright";
import { ADMIN_PASSWORD, expect } from "./fixtures.js";
import type { StartedCore } from "./start-core.js";

/** Erster Admin der Tests */
export const ADMIN_LOGIN = "admin";

/** Setup über die API in einem eigenen Kontext ohne Cookie: die Seite bleibt abgemeldet */
export async function setupAdmin(core: StartedCore) {
  const setup = await request.newContext();
  const data = { name: "Admin", login: ADMIN_LOGIN, password: ADMIN_PASSWORD };
  const response = await setup.post(`${core.url}/api/v1/auth/setup`, { data });
  expect(response.ok()).toBe(true);
  await setup.dispose();
}

/**
 * Setup über die API, Anmeldung über `#/login`, danach `path`.
 * Seiten wie `#/devices` sind ohne Anmeldung lesbar und zeigen kein Formular.
 */
export async function login(page: Page, core: StartedCore, path = "/devices") {
  await setupAdmin(core);
  await loginAs(page, core, ADMIN_LOGIN, ADMIN_PASSWORD, path);
}

/** Anmeldung eines vorhandenen Benutzers über `#/login`, danach `path` */
export async function loginAs(
  page: Page,
  core: StartedCore,
  name: string,
  password: string,
  path = "/devices",
) {
  await page.goto(`${core.url}/#/login`);
  await page.getByLabel("Anmeldename").fill(name);
  const field = page.getByLabel("Passwort", { exact: true });
  await field.fill(password);
  await page.getByRole("button", { name: "Anmelden" }).click();
  // Das Formular verschwindet erst mit der Sitzung; „Übersicht“ sieht auch der anonyme Leser
  await expect(field).toHaveCount(0);
  if (path === "/login") return;
  await expect(navLink(page, "Übersicht")).toBeVisible();
  await page.goto(`${core.url}/#${path}`);
}

/** Projekt `mobile`: Navigation über die Reiter und „Mehr“ statt der Seitenleiste */
export function isMobile(): boolean {
  return test.info().project.name === "mobile";
}

/** Eintrag von „Betrieb“ oder „Verwaltung“: in der Seitenleiste bzw. mobil unter „Mehr“ */
export async function menuLink(page: Page, name: string) {
  if (!isMobile()) return navLink(page, name);
  await navLink(page, "Mehr").click();
  return page.getByRole("main").getByRole("link", { name, exact: true });
}

/** Link der sichtbaren Navigation (Seitenleiste auf dem Desktop, Reiter mobil) */
export function navLink(page: Page, name: string) {
  return page.getByRole("navigation").getByRole("link", { name, exact: true });
}

/** Anfragen mit dem Cookie der Seite brauchen die eigene Herkunft (Origin-Prüfung) */
export function sameOrigin(core: StartedCore, data: object) {
  return { data, headers: { origin: core.url } };
}

/** Legt ein Gerät an, standardmäßig des Simulators (startet ihn bei Bedarf) */
export async function createDevice(
  page: Page,
  core: StartedCore,
  type: string,
  name: string,
  config = {},
  addon = "simulator",
): Promise<string> {
  return voltgateApi(page, core.url).createDevice({ addon, type, name, config });
}

/** Legt ein Gerät des Simulators mit neuer Verbindung an (`asset.device` = Kennung der Verbindung) */
export async function createAsset(
  page: Page,
  core: StartedCore,
  device: { type: string; name: string; config?: Record<string, unknown> },
  asset: Omit<NewAsset, "device" | "name"> & { name?: string },
): Promise<Asset> {
  return voltgateApi(page, core.url).createAsset({
    ...asset,
    device,
    name: asset.name ?? device.name,
  });
}

/** Eigenes Passwort der Test-User nach dem Startpasswort */
export const USER_PASSWORD = "eigenes-passwort-42";

/**
 * Zweiter Browser-Kontext für einen angelegten User: Anmeldung mit dem Startpasswort und eigenes
 * Passwort über die API (ohne die Seite „Neues Passwort festlegen“)
 */
export async function userContext(
  browser: Browser,
  core: StartedCore,
  login: string,
  start: string,
) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const loggedIn = await page.request.post(
    `${core.url}/api/v1/auth/login`,
    sameOrigin(core, { login, password: start }),
  );
  expect(loggedIn.ok(), await loggedIn.text()).toBe(true);
  const changed = await page.request.put(
    `${core.url}/api/v1/auth/password`,
    sameOrigin(core, { password: USER_PASSWORD }),
  );
  expect(changed.ok(), await changed.text()).toBe(true);
  return { context, page };
}
