// Benachrichtigungen je Gerät mit hello-worker als Zustell-Addon: „Nur einmal“ springt nach „Fertig“
// auf „Aus“; ein Benutzer ohne Freigabe ändert „Fertig“, aber nicht „Nicht erreichbar“
import type { Page } from "@playwright/test";
import type { AssetNotifications } from "@voltgate/sdk/schema";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { installHello } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, login, sameOrigin, userContext } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

test.use({ coreArgs: ["--time-scale", "60", "--start-time", "2026-01-10T01:45:00+01:00"] });

const PATH = "/api/v1/assets/waschmaschine/notifications";

/** hello-worker installieren und einen Kanal für Meldungen der Geräte melden lassen */
async function installDelivery(page: Page, core: StartedCore) {
  await installHello(page, core);
  const url = `${core.url}/api/v1/addons/hello-worker/routes/notifications`;
  const report = () => page.request.post(url, sameOrigin(core, { channels: 1 }));
  await expect.poll(async () => (await report()).ok()).toBe(true);
}

const rule = (page: Page, kind: string) =>
  page.getByTestId("notifications").locator(`[data-kind=${kind}]`);
const option = (page: Page, kind: string, name: string) =>
  rule(page, kind).getByRole("radio", { name, exact: true });

async function washer(page: Page, core: StartedCore) {
  const config = { power: 1800 };
  const device = { type: "sim-switch", name: "Waschmaschine", config };
  await createAsset(page, core, device, { function: "consumer", switchable: true });
}

test("„Fertig: Nur einmal“ gilt für einen Lauf und steht danach auf „Aus“", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  await washer(page, core);
  // Geschaltet wird nur mit Netzanschluss und außerhalb des Schattenbetriebs
  await createAsset(page, core, { type: "sim-grid", name: "Netz" }, { function: "grid" });
  await api.put("/api/v1/control/settings", { dryRun: false });
  await page.goto(`${core.url}/#/devices/waschmaschine`);
  const card = page.getByTestId("notifications");
  await expect(card.getByTestId("delivery")).toContainText("Installiere oder aktualisiere");
  await installDelivery(page, core);
  await expect(card.getByTestId("delivery")).toHaveCount(0);

  await option(page, "finished", "Nur einmal").click();
  await expect(rule(page, "finished")).toContainText("Meldet den nächsten Lauf");
  const mode = (value: "on" | "off") =>
    api.put("/api/v1/consumers/waschmaschine/mode", { mode: value });
  await mode("on");
  await expect(rule(page, "finished")).toContainText("Meldet das Ende dieses Laufs", {
    timeout: 15_000,
  });
  await mode("off");
  // 5 min Wartezeit = 5 s im Zeitraffer
  await expect(option(page, "finished", "Aus")).toHaveAttribute("aria-checked", "true", {
    timeout: 20_000,
  });
  const { rules, running } = await api.get<AssetNotifications>(PATH);
  expect(rules).toContainEqual({ kind: "finished", mode: "off" });
  expect(running).toBe(false);
});

test("ein Benutzer ohne Freigabe ändert „Fertig“, aber nicht „Nicht erreichbar“", async ({
  page,
  core,
  browser,
}) => {
  await login(page, core, "/login");
  const admin = voltgateApi(page, core.url);
  await washer(page, core);
  const created = await admin.createUser({ name: "Jonas Keller", login: "jonas" });
  const jonas = await userContext(browser, core, "jonas", created.password);
  await jonas.page.goto(`${core.url}/#/devices/waschmaschine`);
  await option(jonas.page, "finished", "Immer").click();
  await expect(option(jonas.page, "finished", "Immer")).toHaveAttribute("aria-checked", "true");
  await expect
    .poll(async () => (await admin.get<AssetNotifications>(PATH)).rules)
    .toContainEqual({ kind: "finished", mode: "always" });
  await expect(rule(jonas.page, "unreachable").getByRole("radio")).toHaveCount(0);
  await expect(rule(jonas.page, "unreachable").getByTestId("mode")).toHaveText("Immer");
  await expect(jonas.page.getByTestId("notifications").getByRole("button")).toHaveCount(0);
  const denied = await jonas.page.request.put(
    `${core.url}${PATH}/rules/unreachable`,
    sameOrigin(core, { mode: "off" }),
  );
  expect(denied.status()).toBe(403);
  await jonas.context.close();
});
