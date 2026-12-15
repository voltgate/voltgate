// Gemeinsame Schritte der E2E-Tests: Setup und Anmeldung, Anfragen mit dem Cookie der Seite
import { request, type Page } from "@playwright/test";
import { ADMIN_PASSWORD, expect } from "./fixtures.js";
import type { StartedCore } from "./start-core.js";

/** Setup über die API (eigener Kontext ohne Cookie), Anmeldung über die UI auf `path` */
export async function login(page: Page, core: StartedCore, path = "/settings/devices") {
  const setup = await request.newContext();
  await setup.post(`${core.url}/api/v1/auth/setup`, { data: { password: ADMIN_PASSWORD } });
  await setup.dispose();
  await page.goto(`${core.url}/#${path}`);
  await page.getByLabel("Passwort").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Anmelden" }).click();
  await expect(page.getByRole("button", { name: "Abmelden" })).toBeVisible();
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
  const data = { addon, type, name, config };
  const response = await page.request.post(`${core.url}/api/v1/devices`, sameOrigin(core, data));
  expect(response.status(), await response.text()).toBe(201);
  return ((await response.json()) as { id: string }).id;
}
