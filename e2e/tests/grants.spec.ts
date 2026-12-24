// Freigaben: Der Admin gibt Jonas einen ganzen Raum frei (gesperrte Geräte bleiben außen vor), Jonas
// schaltet die Steckdose in Liste und Detail, setzt dort ein Strategie-Ziel und sieht Wallbox und ihr
// Ziel gesperrt; „Wer darf schalten“ im Gerätedetail des Admins
import type { Page } from "@playwright/test";
import type { ConsumerList, UserList } from "@voltgate/sdk/schema";
import { voltgateApi, type VoltgateApi } from "@voltgate/sdk/testing/playwright";
import { expect, test } from "../helpers/fixtures.js";
import { login, navLink, sameOrigin, userContext } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

/** Werkstatt mit Steckdose (schaltbar) und Pumpe (nur messen), Garage mit Wallbox, Strompreis-Addon */
async function plant(api: VoltgateApi) {
  await api.setHouse({
    floors: { count: 1, basement: false },
    rooms: [
      { name: "Werkstatt", floor: "eg", icon: "box" },
      { name: "Garage", floor: "eg", icon: "car" },
    ],
  });
  await api.createAsset({
    ...{ device: sim("sim-switch", "Steckdose", { power: 500 }), function: "consumer" },
    ...{ name: "Steckdose", room: "werkstatt", switchable: true },
  });
  await api.createAsset({
    ...{ device: sim("sim-switch", "Pumpe", { power: 400 }), function: "consumer" },
    ...{ name: "Pumpe", room: "werkstatt" },
  });
  await api.createAsset({
    ...{ device: sim("sim-charger", "Wallbox"), function: "consumer", name: "Wallbox" },
    ...{ room: "garage", switchable: true },
  });
  await api.put("/api/v1/addons/strategy-tariff/enabled", { enabled: true, confirm: true });
}

async function mode(api: VoltgateApi, id: string) {
  const { consumers } = await api.get<ConsumerList>("/api/v1/consumers");
  return consumers.find((each) => each.id === id)?.mode;
}

/** „Darf schalten“: ganzer Raum Werkstatt (ohne die gesperrte Pumpe), dann speichern */
async function grantWorkshop(page: Page, core: StartedCore, id: number) {
  await page.goto(`${core.url}/#/users/${id}`);
  const card = page.getByTestId("user-card");
  const grants = page.getByTestId("grants");
  await expect(grants).toContainText("0 von 2");
  await expect(grants.locator("span.locked[data-asset=pumpe]")).toContainText("Pumpe");
  await grants.locator("[data-room=werkstatt] > voltgate-checkbox").click();
  await expect(
    grants.locator("voltgate-checkbox[data-asset=steckdose] [role=checkbox]"),
  ).toHaveAttribute("aria-checked", "true");
  await expect(grants).toContainText("1 von 2");
  await card.getByRole("button", { name: "Speichern" }).click();
  await expect(card.getByRole("status")).toHaveText("Gespeichert.");
}

/** Modus der Steckdose in der Liste auf „An“ (Knopf ⏻ in Tabelle bzw. Karte); die Wallbox ohne Knöpfe */
async function switchInList(page: Page) {
  const modes = (name: string) => page.getByRole("group", { name: `Modus von ${name}` });
  await modes("Steckdose").getByRole("button", { name: "An", exact: true }).click();
  await expect(modes("Wallbox")).toHaveCount(0);
}

test("Freigaben: ganzer Raum, Schalten und Strategie-Ziel als User, „Wer darf schalten“", async ({
  page,
  core,
  browser,
}) => {
  await login(page, core, "/login");
  const admin = voltgateApi(page, core.url);
  await plant(admin);
  const created = await admin.createUser({ name: "Jonas Keller", login: "jonas" });
  await grantWorkshop(page, core, created.id);
  const { users } = await admin.get<UserList>("/api/v1/users");
  expect(users.find((user) => user.id === created.id)?.grants).toEqual(["steckdose"]);

  // „Wer darf schalten“ im Detail der Steckdose
  await page.goto(`${core.url}/#/devices/steckdose`);
  const who = page.getByTestId("who");
  await expect(who.locator("[data-user=admin]")).toContainText("Admin · immer");
  await expect(who.locator("[data-user=jonas]")).toContainText("freigegeben");

  // Jonas schaltet die Steckdose in Liste und Detail; die Wallbox bleibt gesperrt
  const jonas = await userContext(browser, core, "jonas", created.password);
  const jonasApi = voltgateApi(jonas.page, core.url);
  await jonas.page.goto(`${core.url}/#/devices`);
  await expect(navLink(jonas.page, "Übersicht")).toBeVisible();
  await switchInList(jonas.page);
  await expect.poll(() => mode(admin, "steckdose")).toBe("on");
  await jonas.page.goto(`${core.url}/#/devices/steckdose`);
  // Der gefüllte Knopf ⏻ schaltet aus
  await jonas.page.getByTestId("now").getByRole("button", { name: "An", exact: true }).click();
  await expect.poll(() => mode(admin, "steckdose")).toBe("off");
  const denied = await jonas.page.request.put(
    `${core.url}/api/v1/consumers/wallbox/mode`,
    sameOrigin(core, { mode: "on" }),
  );
  expect(denied.status()).toBe(403);
  expect((await denied.json()).code).toBe("not-granted");

  // Strategie-Ziel an der Steckdose setzen; an der Wallbox nur lesen
  const row = jonas.page
    .getByTestId("strategies")
    .locator('[data-strategy="strategy-tariff/tariff"]');
  await row.getByTestId("strategy-toggle").click();
  const footer = jonas.page.getByTestId("strategy-footer");
  await expect(footer).toContainText("Ungespeichert: Strompreis");
  await footer.getByRole("button", { name: "Übernehmen" }).click();
  await expect(footer).toContainText("Gespeichert – gilt ab dem nächsten Regelzyklus");
  const saved = await jonasApi.get<{ enabled: boolean }>(
    "/api/v1/strategies/strategy-tariff/tariff/targets/steckdose",
  );
  expect(saved.enabled).toBe(true);
  await jonas.page.goto(`${core.url}/#/devices/wallbox`);
  await expect(jonas.page.getByTestId("now").locator("voltgate-mode-buttons")).toHaveCount(0);
  const locked = jonas.page.getByTestId("strategies");
  await expect(locked.locator("[data-strategy]").first()).toBeVisible();
  await expect(locked.getByTestId("strategy-toggle")).toHaveCount(0);
  await expect(jonas.page.getByTestId("strategy-footer")).toHaveCount(0);
  await jonas.context.close();
});
