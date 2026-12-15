import { expect, test } from "../helpers/fixtures.js";
import { createDevice, login, sameOrigin } from "../helpers/session.js";

test("Geräte: Simulator-Anlage anlegen, Live-Werte, Schalten mit Bestätigung", async ({
  page,
  core,
}) => {
  await login(page, core);

  // Erstes Gerät über den Dialog; das aktiviert den Simulator
  await page.getByRole("button", { name: "Gerät hinzufügen" }).click();
  await page.getByLabel("Gerätetyp").selectOption({ label: "Simulierter Netzzähler" });
  await expect(page.getByLabel("Name")).toHaveValue("Simulierter Netzzähler");
  await page.getByLabel("Name").fill("Netz");
  await page.getByRole("button", { name: "Verbindung testen" }).click();
  await expect(page.getByTestId("test-result")).toHaveText("Simuliertes Gerät bereit.");
  await page.getByRole("button", { name: "Speichern" }).click();
  const power = page.locator("[data-capability='meter.power@1'] [data-key=power] voltgate-value");
  await expect(power).toBeVisible();
  await page.getByRole("button", { name: "Zurück" }).click();

  // Weitere Geräte über die API
  await createDevice(page, core, "sim-pv", "PV", { kwp: 8 });
  await createDevice(page, core, "sim-battery", "Batterie");
  await createDevice(page, core, "sim-charger", "Wallbox");
  const plug = await createDevice(page, core, "sim-switch", "Trockner", { power: 2000 });
  await createDevice(page, core, "sim-switch", "Pumpe", { power: 400 });
  await page.reload();
  const items = page.locator("li[data-device]");
  await expect(items).toHaveCount(6);
  for (const item of await items.all()) await expect(item.getByTestId("main-value")).toBeVisible();

  // Schalten per API: bestätigt innerhalb von 2 s
  const started = Date.now();
  const command = { capability: "switch@1", name: "set", args: { on: true } };
  const response = await page.request.post(
    `${core.url}/api/v1/devices/${plug}/commands`,
    sameOrigin(core, command),
  );
  expect(await response.json()).toMatchObject({ confirmed: true });
  expect(Date.now() - started).toBeLessThan(2_000);

  // Detailansicht zeigt den neuen Zustand; Ausschalten über den Befehl in der UI
  await page.locator(`li[data-device=${plug}]`).getByRole("button", { name: "Trockner" }).click();
  const on = page.locator("[data-capability='switch@1'] [data-key=on]");
  await expect(on).toHaveText("An");
  await page.getByRole("button", { name: "Schalten" }).click();
  await expect(page.getByRole("status")).toContainText("Bestätigt nach");
  await expect(on).toHaveText("Aus");
});

test.describe("im Zeitraffer", () => {
  test.use({ coreArgs: ["--time-scale", "10"] });

  test("Geräte: Fehlermodus stale zeigt veraltete Werte", async ({ page, core }) => {
    await login(page, core);
    const id = await createDevice(page, core, "sim-house", "Haus");
    await page.reload();
    const item = page.locator(`li[data-device=${id}]`);
    await expect(item.getByTestId("main-value").locator("voltgate-value")).toBeVisible();
    await expect(item.locator("[data-quality]")).toHaveCount(0);

    const stale = sameOrigin(core, { config: { fault: "stale" } });
    expect((await page.request.put(`${core.url}/api/v1/devices/${id}`, stale)).ok()).toBe(true);
    // 30 s ohne Meldung sind im Zeitraffer 3 s
    await expect(item.locator("[data-quality=stale]")).toHaveText("Veraltet", { timeout: 10_000 });
  });
});
