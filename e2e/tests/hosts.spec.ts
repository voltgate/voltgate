// Eigene Domain: unter einem fremden Namen erst nur der Hinweis, nach dem Eintrag in den Einstellungen
// sofort die Oberfläche. Der Browser löst die Domain auf den Core auf, wie bei einem Eintrag im DNS.
import { expect, test } from "../helpers/fixtures.js";
import { login } from "../helpers/session.js";

const DOMAIN = "voltgate.example.org";
test.use({ launchOptions: { args: [`--host-resolver-rules=MAP ${DOMAIN} 127.0.0.1`] } });

test("Eigene Domain in den Einstellungen eintragen und entfernen", async ({ page, core }) => {
  const url = `http://${DOMAIN}:${new URL(core.url).port}/`;
  const refused = await page.goto(url);
  expect(refused?.status()).toBe(421);
  await expect(page.locator("body")).toContainText(
    `voltgate ist unter ${DOMAIN} nicht freigegeben. Öffne es über die IP-Adresse`,
  );

  await login(page, core, "/settings");
  const card = page.getByTestId("hosts");
  await card.getByLabel("Domain", { exact: true }).fill("kein name");
  await card.getByLabel("Domain", { exact: true }).press("Enter");
  await expect(card.getByRole("alert")).toContainText("keine gültige Domain");
  await card.getByLabel("Domain", { exact: true }).fill(`https://${DOMAIN}/`);
  await card.getByLabel("Domain", { exact: true }).press("Enter");
  await expect(card.locator(`[data-host="${DOMAIN}"]`)).toBeVisible();
  await expect(card.getByRole("alert")).toHaveCount(0);

  expect((await page.goto(url))?.status()).toBe(200);
  await expect(page.getByRole("navigation").first()).toBeVisible();

  await page.goto(`${core.url}/#/settings`);
  await card.getByRole("button", { name: "Entfernen" }).click();
  await expect(card.locator(`[data-host="${DOMAIN}"]`)).toHaveCount(0);
  expect((await page.goto(url))?.status()).toBe(421);
});
