// Gemeinsame Schritte der E2E-Tests: Setup und Anmeldung, Anfragen mit dem Cookie der Seite
import { request, test, type Page } from "@playwright/test";
import type { Asset } from "@voltgate/sdk/schema";
import { voltgateApi, type NewAsset } from "@voltgate/sdk/testing/playwright";
import { ADMIN_PASSWORD, expect } from "./fixtures.js";
import type { StartedCore } from "./start-core.js";

/**
 * Setup über die API (eigener Kontext ohne Cookie), Anmeldung über `#/login`, danach `path`.
 * Seiten wie `#/devices` sind ohne Anmeldung lesbar und zeigen kein Formular.
 */
export async function login(page: Page, core: StartedCore, path = "/devices") {
  const setup = await request.newContext();
  await setup.post(`${core.url}/api/v1/auth/setup`, { data: { password: ADMIN_PASSWORD } });
  await setup.dispose();
  await page.goto(`${core.url}/#/login`);
  const password = page.getByLabel("Passwort", { exact: true });
  await password.fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  // Das Formular verschwindet erst mit der Sitzung; „Übersicht“ sieht auch der anonyme Leser
  await expect(password).toHaveCount(0);
  await expect(navLink(page, "Übersicht")).toBeVisible();
  if (path !== "/login") await page.goto(`${core.url}/#${path}`);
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
