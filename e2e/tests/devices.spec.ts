// Geräte: Liste nach Raum mit Filtern, Suche, Modus und Reihenfolge; Gerätedetail mit Regelung,
// Strategien, Befehlen und „Schalten erlauben“; „Gerät hinzufügen“ in drei Schritten (auch zwei
// vorgeschlagene Geräte an einer Verbindung); Einordnen einer Verbindung, auch einer unvollständig
// eingeordneten; Lesen ohne Anmeldung; mobil Karten je
// Raum mit den Modus-Knöpfen ⏻ und ☀ und die Schritte als Vollbild-Sheet
import type { Page } from "@playwright/test";
import type { ConsumerList } from "@voltgate/sdk/schema";
import { voltgateApi, type VoltgateApi } from "@voltgate/sdk/testing/playwright";
import { addDialog, continueToPlace, pickMaker } from "../helpers/add-device.js";
import { installHello } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import { createDevice, isMobile, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";
import { showTechnik } from "../helpers/technik.js";

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

/**
 * Haus mit KG (Keller) und EG (Garage); Netz ohne Raum, Wallbox in der Garage, im Keller der
 * Trockner (schaltbar) und die Pumpe (nur messen)
 */
async function plant(page: Page, core: StartedCore): Promise<VoltgateApi> {
  const api = voltgateApi(page, core.url);
  await api.setHouse({
    floors: { count: 2, basement: true },
    rooms: [
      { name: "Keller", floor: "kg", icon: "box" },
      { name: "Garage", floor: "eg", icon: "car" },
    ],
  });
  await api.createAsset({ device: sim("sim-grid", "Netzzähler"), function: "grid", name: "Netz" });
  await api.createAsset({
    ...{ device: sim("sim-charger", "Wallbox"), function: "consumer", name: "Wallbox" },
    ...{ room: "garage", switchable: true },
  });
  await api.createAsset({
    ...{ device: sim("sim-switch", "Trockner", { power: 2000 }), function: "consumer" },
    ...{ name: "Trockner", room: "keller", switchable: true },
  });
  await api.createAsset({
    ...{ device: sim("sim-switch", "Pumpe", { power: 400 }), function: "consumer" },
    ...{ name: "Pumpe", room: "keller" },
  });
  return api;
}

async function consumer(api: VoltgateApi, id: string) {
  const { consumers } = await api.get<ConsumerList>("/api/v1/consumers");
  return consumers.find((each) => each.id === id);
}

/** Geregelte Verbraucher nach Priorität */
async function order(api: VoltgateApi): Promise<string[]> {
  const { consumers } = await api.get<ConsumerList>("/api/v1/consumers");
  const controlled = consumers.filter((each) => ["wallbox", "trockner"].includes(each.id));
  return controlled.sort((a, b) => a.priority - b.priority).map((each) => each.id);
}

const groupsOf = (page: Page) =>
  page
    .getByTestId("device-table")
    .locator("tr.grp")
    .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.group));

test("Geräteliste: Gruppen nach Raum, Filter, Suche, Modus und Reihenfolge", async ({
  page,
  core,
}) => {
  test.skip(isMobile(), "Tabelle nur auf dem Desktop");
  await login(page, core, "/login");
  const api = await plant(page, core);
  await page.goto(`${core.url}/#/devices`);
  const table = page.getByTestId("device-table");

  // Räume von unten nach oben, dann „Ohne Raum“; Leistung live, „Nur Messen“ mit Schloss
  await expect.poll(() => groupsOf(page)).toEqual(["keller", "garage", "none"]);
  await expect(table.locator("tr[data-asset=netz] [data-testid=power]")).toHaveText(/W$/);
  await expect(table.locator("tr[data-asset=pumpe]")).toContainText("Nur Messen");

  // Etage, Funktion und Suche
  await page.getByRole("radiogroup", { name: "Etage" }).getByRole("radio", { name: "KG" }).click();
  await expect.poll(() => groupsOf(page)).toEqual(["keller"]);
  await page
    .getByRole("radiogroup", { name: "Etage" })
    .getByRole("radio", { name: "Alle" })
    .click();
  await page.locator("select[name=fn]").selectOption("grid");
  await expect(table.locator("tr[data-asset]")).toHaveCount(1);
  await page.locator("select[name=fn]").selectOption("all");
  await page.getByLabel("Gerät oder Typ suchen").fill("pump");
  await expect(table.locator("tr[data-asset]")).toHaveCount(1);
  await expect(table.locator("tr[data-asset=pumpe]")).toBeVisible();
  await page.getByLabel("Gerät oder Typ suchen").fill("");

  // Modus direkt in der Liste
  await table
    .locator("tr[data-asset=trockner]")
    .getByRole("button", { name: "An", exact: true })
    .click();
  await expect.poll(async () => (await consumer(api, "trockner"))?.mode).toBe("on");

  // Reihenfolge: den ersten geregelten Verbraucher per Tastatur nach unten schieben
  const before = await order(api);
  await page.getByRole("button", { name: "Reihenfolge" }).click();
  const dialog = page.getByRole("dialog", { name: "Reihenfolge der geregelten Verbraucher" });
  const handle = dialog.locator(`li[data-id=${before[0]}] .voltgate-sort-handle`);
  await handle.focus();
  await handle.press("Space");
  await handle.press("ArrowDown");
  await page.keyboard.press("Space");
  await dialog.getByRole("button", { name: "Übernehmen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => order(api)).toEqual([before[1], before[0]]);

  // Der Name führt ins Detail
  await table.locator("tr[data-asset=trockner]").getByRole("link", { name: "Trockner" }).click();
  await expect(page).toHaveURL(/#\/devices\/trockner$/);
  await expect(page.getByRole("heading", { name: "Trockner", level: 1 })).toBeVisible();
});

test("Gerätedetail: Regelung, Strategien, Befehl und „Schalten erlauben“ aus", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const api = await plant(page, core);
  await api.put("/api/v1/addons/strategy-tariff/enabled", { enabled: true, confirm: true });
  await page.goto(`${core.url}/#/devices/trockner`);
  await expect(page.getByRole("heading", { name: "Trockner", level: 1 })).toBeVisible();
  await expect(page.getByTestId("pill")).toContainText("Smart");

  // Regelung bearbeiten: Nennleistung setzen
  const control = page.getByTestId("control");
  await expect(control.getByTestId("priority")).toContainText("von 2");
  await control.getByRole("button", { name: "Bearbeiten" }).click();
  const edit = page.getByRole("dialog", { name: "Regelung: Trockner" });
  await edit.getByLabel("Nennleistung").fill("1000");
  await edit.getByRole("button", { name: "Speichern" }).click();
  await expect(edit).toHaveCount(0);
  // Die Schwelle kommt aus dem Core und folgt der Nennleistung ohne Neuladen
  await expect(control.getByTestId("threshold")).toHaveText("1,0 kW");
  await control.getByRole("button", { name: "Bearbeiten" }).click();
  await edit.getByLabel("Nennleistung").fill("600");
  await edit.getByRole("button", { name: "Speichern" }).click();
  await expect(edit).toHaveCount(0);
  await expect(control.getByTestId("threshold")).toHaveText("600 W");

  // Karte „Strategien“ mit der Zeile des Strompreis-Addons (aus)
  const strategies = page.getByTestId("strategies");
  const tariff = strategies.locator('[data-strategy="strategy-tariff/tariff"]');
  await expect(tariff.getByTestId("strategy-summary")).toHaveText("Aus");

  // Befehl an die Verbindung, solange Schalten erlaubt ist
  await showTechnik(page);
  const connection = page.getByTestId("connection");
  await expect(connection.getByTestId("state")).toHaveText("verbunden");
  await expect(connection.getByTestId("enabled")).toHaveText("aktiv");
  const openCommands = page.getByTestId("commands");
  const commands = page.getByRole("dialog", { name: "Befehle senden (Test)" });
  await openCommands.click();
  await commands.getByRole("button", { name: "Einschalten" }).click();
  await expect(commands.getByRole("status")).toContainText("Bestätigt nach");
  await commands.getByText("Schließen", { exact: true }).click();
  await expect(commands).toHaveCount(0);

  // Verbindung bearbeiten: Formular des Typs, Speichern über PUT
  await connection.getByRole("button", { name: "Bearbeiten" }).click();
  const connectionDialog = page.getByRole("dialog", { name: "Verbindung bearbeiten" });
  await expect(connectionDialog.getByLabel("Name")).toHaveValue("Trockner");
  await connectionDialog.getByLabel("Name").fill("Trockner-Steckdose");
  await connectionDialog.getByRole("button", { name: "Speichern" }).click();
  await expect(connectionDialog).toHaveCount(0);
  const { devices } = await api.get<{ devices: { name: string }[] }>("/api/v1/devices");
  expect(devices.map((each) => each.name)).toContain("Trockner-Steckdose");

  // Verbindung über den Schalter im Dialog deaktivieren und wieder aktivieren
  const setActive = async () => {
    await connection.getByRole("button", { name: "Bearbeiten" }).click();
    await connectionDialog.getByRole("switch", { name: "Verbindung aktiv" }).click();
    await connectionDialog.getByRole("button", { name: "Speichern" }).click();
    await expect(connectionDialog).toHaveCount(0);
  };
  await setActive();
  await expect(connection.getByTestId("state")).toHaveText("getrennt");
  await expect(connection.getByTestId("enabled")).toHaveText("inaktiv");
  await expect(openCommands).toHaveCount(0);
  await setActive();
  await expect(connection.getByTestId("state")).toHaveText("verbunden");

  // „Schalten erlauben“ aus: Rückfrage, dann „Nur Messen“, Modus „Aus“, Befehle gesperrt
  await page.getByTestId("switchable").click();
  const confirm = page.getByRole("dialog", { name: "Schalten nicht mehr erlauben?" });
  await confirm.getByRole("button", { name: "Nicht mehr erlauben" }).click();
  await expect(page.getByTestId("now")).toContainText("Nur Messen.");
  await expect(page.getByTestId("pill")).toHaveText("Nur Messen");
  await expect.poll(async () => (await consumer(api, "trockner"))?.mode).toBe("off");
  await openCommands.click();
  await expect(commands).toContainText("Steuernde Befehle gibt es nur mit „Schalten erlauben“.");
  await commands.getByText("Schließen", { exact: true }).click();
  // Strategien bleiben sichtbar mit Hinweis; die Vorschau ist grau, ihr Knopf führt zum Schalter
  await expect(strategies.getByTestId("strategy-locked")).toContainText(
    "Wirkt erst, wenn du Schalten erlaubst.",
  );
  const outlook = page.getByTestId("outlook");
  await expect(outlook.locator("voltgate-outlook-chart[muted]")).toHaveCount(1);
  const locked = outlook.getByTestId("outlook-locked");
  await expect(locked).toContainText("Wirkt erst, wenn du Schalten erlaubst.");
  await locked.getByRole("button", { name: "Zu „Schalten erlauben“" }).click();
  await expect(page.getByTestId("switchable").getByRole("switch")).toBeFocused();
});

interface AssetRow {
  id: string;
  device: string;
  function: string;
  room: string | null;
  switchable: boolean;
}

async function assetsOf(api: VoltgateApi): Promise<AssetRow[]> {
  return (await api.get<{ assets: AssetRow[] }>("/api/v1/assets")).assets;
}

test("Gerät hinzufügen: Simulator-Steckdose in drei Schritten", async ({ page, core }) => {
  test.skip(isMobile(), "Schrittanzeige nur auf dem Desktop");
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  await api.setHouse({
    floors: { count: 2, basement: true },
    rooms: [{ name: "Keller", floor: "kg", icon: "box" }],
  });
  await page.goto(`${core.url}/#/devices`);
  await page.getByRole("link", { name: "Gerät hinzufügen" }).click();
  const dialog = addDialog(page);
  const current = dialog.locator("voltgate-steps li[aria-current=step]");
  await expect(current).toHaveText("1 · Gerät");

  // Schritt 2: Name und Test; „Weiter“ öffnet Schritt 3 mit dem Testergebnis
  await pickMaker(page, "Simulator", "Simulierte Steckdose");
  await expect(current).toHaveText("2 · Verbindung");
  await expect(page.getByLabel("Name")).toHaveValue("Simulierte Steckdose");
  await page.getByLabel("Name").fill("Truhe");
  await dialog.getByRole("button", { name: "Verbindung testen" }).click();
  await expect(dialog.getByTestId("test-result")).toHaveText("Simuliertes Gerät bereit.");
  let form = await continueToPlace(page);
  await expect(current).toHaveText("3 · Einordnen");
  const head = form.getByTestId("connection-head");
  await expect(head.getByTestId("connection-title")).toHaveText("Simulator · Verbindung geprüft");
  await expect(head.getByTestId("connection-detected")).toHaveText("Erkannt: schalten und messen");
  await expect(head).toContainText("Simuliertes Gerät bereit.");

  // Zurück behält die Werte der Verbindung
  await form.getByRole("button", { name: "Zurück" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Truhe");
  form = await continueToPlace(page);
  await form.getByLabel("Raum").selectOption({ label: "Keller" });
  await form.getByRole("radio", { name: "Verbraucher" }).click();
  await form.getByRole("switch", { name: "Schalten erlauben" }).click();
  await form.getByRole("button", { name: "Gerät anlegen" }).click();

  await expect(page).toHaveURL(/#\/devices\/truhe$/);
  await expect(page.getByRole("heading", { name: "Truhe", level: 1 })).toBeVisible();
  const truhe = (await assetsOf(api)).find((each) => each.id === "truhe");
  expect(truhe).toMatchObject({ function: "consumer", room: "keller", switchable: true });
});

test("Gerät hinzufügen: Speichersystem schlägt Speicher und Erzeuger vor", async ({
  page,
  core,
}) => {
  await login(page, core, "/devices/new");
  const api = voltgateApi(page, core.url);
  await pickMaker(page, "Simulator", "Simuliertes Speichersystem");
  await page.getByLabel("Name").fill("Wechselrichter");
  const form = await continueToPlace(page);

  // Zwei Blöcke aus `assets` des Typs, kein Link mehr: keine Funktion ist frei
  const first = form.locator("[data-block='0']");
  const second = form.locator("[data-block='1']");
  const checked = (block: typeof first, name: string) =>
    expect(block.getByRole("radio", { name })).toHaveAttribute("aria-checked", "true");
  await checked(first, "Speicher");
  await checked(second, "Erzeuger");
  await expect(first.getByLabel("Name")).toHaveValue("Wechselrichter Speicher");
  await expect(second.getByLabel("Name")).toHaveValue("Wechselrichter Erzeuger");
  await expect(form.getByRole("button", { name: /Weiteres Gerät dieser Verbindung/ })).toHaveCount(
    0,
  );
  await first.getByLabel("Name").fill("Hausbatterie");
  await second.getByLabel("Name").fill("PV-Anlage");
  await form.getByRole("button", { name: "2 Geräte anlegen" }).click();

  await expect(page).toHaveURL(/#\/devices\/hausbatterie$/);
  await showTechnik(page);
  await expect(page.getByTestId("connection")).toContainText("PV-Anlage");
  const assets = await assetsOf(api);
  const pv = assets.find((each) => each.id === "pv-anlage");
  const battery = assets.find((each) => each.id === "hausbatterie");
  expect(pv).toMatchObject({ function: "producer" });
  expect(battery).toMatchObject({ function: "storage", device: pv?.device });
});

test("Gerät hinzufügen: PV-Prognose wird ein Dienst ohne Funktion und Raum", async ({
  page,
  core,
}) => {
  await login(page, core, "/devices/new");
  const api = voltgateApi(page, core.url);
  await pickMaker(page, "Simulator", "Simulierte PV-Prognose");
  await page.getByLabel("Name").fill("Dachfläche Haus");
  const form = await continueToPlace(page);

  // Nur der Name; keine Kacheln „Funktion“, kein Raum, kein Fehler
  await expect(form.getByLabel("Name")).toHaveValue("Dachfläche Haus");
  await expect(form.getByTestId("service-hint")).toBeVisible();
  await expect(form.getByRole("radio")).toHaveCount(0);
  await expect(form.getByLabel("Raum")).toHaveCount(0);
  await form.getByRole("button", { name: "Gerät anlegen" }).click();

  await expect(page).toHaveURL(/#\/devices\/dachfl[a-z]*-haus$/);
  const assets = await assetsOf(api);
  expect(assets).toEqual([expect.objectContaining({ function: "service", room: null })]);
});

test("Gerät hinzufügen: erkannte Fähigkeiten und Modell aus dem Verbindungstest", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  await installHello(page, core);
  const api = voltgateApi(page, core.url);
  await page.goto(`${core.url}/#/devices/new`);
  // Standard der Fixture: kann schalten, misst nicht
  await pickMaker(page, "Hallo Worker", "Hallo-Steckdose");
  await page.getByLabel("Name").fill("Truhe");
  const form = await continueToPlace(page);
  const head = form.getByTestId("connection-head");
  await expect(head.getByTestId("connection-title")).toHaveText("Hello Plug · Verbindung geprüft");
  await expect(head.getByTestId("connection-detected")).toHaveText("Erkannt: schalten");
  await expect(form.getByRole("radio", { name: "Messpunkt" })).toBeDisabled();
  await expect(form.getByRole("radio", { name: "Erzeuger" })).toBeDisabled();
  await form.getByRole("radio", { name: "Verbraucher" }).click();
  await form.getByRole("button", { name: "Gerät anlegen" }).click();

  await expect(page).toHaveURL(/#\/devices\/truhe$/);
  await expect(page.getByText("Hello Plug").first()).toBeVisible();
  const { device } = await api.get<{ device: { provides: string[]; model: string } }>(
    "/api/v1/devices/truhe",
  );
  expect(device).toMatchObject({ provides: ["switch@1"], model: "Hello Plug" });
  // Die Spalte „Typ“ gibt es nur in der Tabelle auf dem Desktop
  if (isMobile()) return;
  await page.goto(`${core.url}/#/devices`);
  await expect(page.locator("[data-asset=truhe]")).toContainText("Hello Plug");
});

test("Verbindung bearbeiten: neuer Test ohne Schalten entzieht nach Rückfrage die Erlaubnis", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  await installHello(page, core);
  const api = voltgateApi(page, core.url);
  await api.createAsset({
    device: {
      addon: "hello-worker",
      type: "hello-plug",
      name: "Steckdose",
      config: { meter: true },
    },
    ...{ function: "consumer", name: "Truhe", switchable: true },
  });
  await page.goto(`${core.url}/#/devices/truhe`);
  await showTechnik(page);
  const connection = page.getByTestId("connection");
  await connection.getByRole("button", { name: "Bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Verbindung bearbeiten" });
  await dialog.getByLabel("Kann schalten").click();
  await dialog.getByRole("button", { name: "Verbindung testen" }).click();
  await expect(dialog.getByTestId("test-result")).toBeVisible();

  // Abbrechen ändert nichts
  await dialog.getByRole("button", { name: "Speichern" }).click();
  const loss = page.getByRole("dialog", { name: "Schalten fällt weg" });
  await expect(loss).toContainText("Der Test hat nur „messen“ erkannt. Danach fehlt: schalten.");
  await expect(loss).toContainText("Truhe misst dann nur");
  await loss.getByRole("button", { name: "Abbrechen" }).click();
  await expect(loss).toHaveCount(0);
  type Asset = { switchable: boolean };
  expect((await api.get<Asset>("/api/v1/assets/truhe")).switchable).toBe(true);

  await dialog.getByRole("button", { name: "Speichern" }).click();
  await loss.getByRole("button", { name: "Trotzdem speichern" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Nur Messen.")).toBeVisible();
  expect((await api.get<Asset>("/api/v1/assets/truhe")).switchable).toBe(false);
  const { device } = await api.get<{ device: { provides: string[] } }>("/api/v1/devices/steckdose");
  expect(device.provides).toEqual(["meter.power@1"]);
});

interface IdentityInfo {
  device: { identity: { value: string; confirmed: boolean; mismatch: string | null } | null };
}

test("Kennung: vorläufig, anderes Gerät unter der Adresse, Test bestätigt die neue", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  // Mit Netzzähler regelt voltgate (Takt 2 s) und nennt in „Jetzt“ die Begründung
  await api.createAsset({ device: sim("sim-grid", "Netzzähler"), function: "grid", name: "Netz" });
  await api.put("/api/v1/control/settings", { dryRun: false, cycleInterval: 2 });
  const asset = await api.createAsset({
    ...{ device: sim("sim-switch", "Truhe", { power: 300 }), function: "consumer" },
    ...{ name: "Truhe", switchable: true },
  });
  const url = `/api/v1/devices/${asset.device}`;
  const identity = async () => (await api.get<IdentityInfo>(url)).device.identity;

  // Erste Meldung des Simulators: vorläufig, Hinweis mit „Verbindung testen“
  await expect.poll(identity).toMatchObject({ value: "SIM-SWITCH-0001", confirmed: false });
  await page.goto(`${core.url}/#/devices/truhe`);
  await showTechnik(page);
  const connection = page.getByTestId("connection");
  await expect(connection).toContainText("SIM-SWITCH-0001 (vorläufig)");
  await expect(connection.getByTestId("identity-provisional")).toBeVisible();

  // Anderes Gerät unter der Adresse: Warnung mit beiden Kennungen, Begründung in „Jetzt“, Befehl
  // abgewiesen
  await api.post(`/api/v1/addons/simulator/routes/identity/${asset.device}`, {
    identity: "SIM-OTHER-0002",
  });
  await expect.poll(async () => (await identity())?.mismatch).toBe("SIM-OTHER-0002");
  await page.reload();
  const warning = connection.getByTestId("identity-mismatch");
  await expect(warning).toContainText("SIM-OTHER-0002 statt SIM-SWITCH-0001");
  await expect(page.getByTestId("now")).toContainText(
    "Anderes Gerät unter dieser Adresse – keine Befehle",
    { timeout: 20_000 },
  );
  await page.getByTestId("commands").click();
  const commands = page.getByRole("dialog", { name: "Befehle senden (Test)" });
  await commands.getByRole("button", { name: "Einschalten" }).click();
  await expect(commands.getByRole("alert")).toContainText("antwortet ein anderes Gerät");
  await commands.getByText("Schließen", { exact: true }).click();

  // „Verbindung testen“ zeigt die neue Kennung; Speichern bestätigt sie und hebt die Sperre auf
  await connection.getByRole("button", { name: "Bearbeiten" }).click();
  const dialog = page.getByRole("dialog", { name: "Verbindung bearbeiten" });
  await dialog.getByRole("button", { name: "Verbindung testen" }).click();
  await expect(dialog.getByTestId("test-identity")).toContainText("Kennung: SIM-OTHER-0002");
  await expect(dialog.getByTestId("test-identity")).toContainText("bisher SIM-SWITCH-0001");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(identity).toEqual({ value: "SIM-OTHER-0002", confirmed: true, mismatch: null });
  await page.reload();
  await expect(connection).toContainText("SIM-OTHER-0002");
  await expect(connection).not.toContainText("vorläufig");
  await expect(connection.getByTestId("identity-mismatch")).toHaveCount(0);
});

test("Einordnen: Verbindung ohne Gerät als Verbraucher im Keller", async ({ page, core }) => {
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  await api.setHouse({
    floors: { count: 2, basement: true },
    rooms: [{ name: "Keller", floor: "kg", icon: "box" }],
  });
  const device = await createDevice(page, core, "sim-switch", "Steckdose", { power: 150 });
  await page.goto(`${core.url}/#/devices`);
  const connection = page.locator(`[data-device=${device}]`);
  await expect(connection).toContainText("Steckdose");
  await expect(connection).toContainText("· Verbindung");
  await expect(connection.getByRole("button", { name: "Entfernen" })).toBeVisible();
  await connection.getByRole("button", { name: "Einordnen" }).click();

  const dialog = page.getByRole("dialog", { name: "Einordnen: Steckdose" });
  const form = dialog.getByTestId("asset-form");
  await expect(form.getByTestId("connection-detected")).toHaveText("Erkannt: schalten und messen");
  await form.getByLabel("Name").fill("Gefrierschrank");
  await form.getByLabel("Raum").selectOption({ label: "Keller" });
  await form.getByRole("radio", { name: "Verbraucher" }).click();
  await form.getByRole("switch", { name: "Schalten erlauben" }).click();
  await form.getByRole("button", { name: "Gerät anlegen" }).click();
  await expect(dialog).toHaveCount(0);

  await expect(page.locator("[data-asset=gefrierschrank]")).toBeVisible();
  await expect(page.locator(`[data-device=${device}]`)).toHaveCount(0);
  const assets = await api.get<{ assets: { id: string; room: string; switchable: boolean }[] }>(
    "/api/v1/assets",
  );
  expect(assets.assets.find((each) => each.id === "gefrierschrank")).toMatchObject({
    room: "keller",
    switchable: true,
  });
});

test("Nicht eingeordnet: aktives Addon ohne Gerät führt zu „Gerät hinzufügen“", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  await api.put("/api/v1/addons/simulator/enabled", { enabled: true });
  await page.goto(`${core.url}/#/devices`);
  const idle = page.locator("[data-addon=simulator]");
  await expect(idle).toContainText("Simulator");
  await expect(idle.getByTestId("idle-addon")).toHaveText("Addon aktiv, noch kein Gerät angelegt");
  await idle.getByRole("link", { name: "Gerät anlegen" }).click();

  // Mehrere Gerätetypen: der Dialog öffnet mit aufgeklapptem Hersteller
  await expect(page).toHaveURL(/#\/devices\/new\/simulator$/);
  const dialog = addDialog(page);
  await expect(dialog.locator("[data-maker=simulator]")).toHaveAttribute("aria-expanded", "true");
  await expect(dialog.locator("[data-type=sim-switch]")).toBeVisible();

  // Mit der ersten Verbindung verschwindet der Hinweis (angelegt über die API, daher neu laden)
  await createDevice(page, core, "sim-switch", "Steckdose");
  await page.goto(`${core.url}/#/devices`);
  await page.reload();
  await expect(page.locator("[data-device]").first()).toBeVisible();
  await expect(page.locator("[data-addon=simulator]")).toHaveCount(0);
});

test("Unvollständig eingeordnet: Speichersystem nur mit Speicher", async ({ page, core }) => {
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  // Ohne Netz zeigt die Übersicht keine Kacheln
  await api.createAsset({ device: sim("sim-grid", "Netzzähler"), function: "grid", name: "Netz" });
  const battery = await api.createAsset({
    ...{ device: sim("sim-ess", "Speichersystem"), function: "storage" },
    ...{ name: "Hausbatterie", switchable: true },
  });
  const pv = page.locator("voltgate-kpi[data-kpi=pv]");
  await page.goto(`${core.url}/#/overview`);
  await expect(page.locator("voltgate-kpi[data-kpi=grid]")).toBeVisible();
  await expect(pv).toHaveCount(0);

  // Liste: „noch frei: Erzeuger“ unter „Nicht eingeordnet“, ohne „Entfernen“
  await page.goto(`${core.url}/#/devices`);
  const row = page.locator(`[data-device=${battery.device}]`);
  await expect(row).toContainText("Speichersystem");
  await expect(row).toContainText("noch frei: Erzeuger");
  await expect(row.getByRole("button", { name: "Einordnen" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Entfernen" })).toHaveCount(0);

  // Detail: Hinweis mit „Gerät anlegen“ öffnet das Formular mit dem Erzeuger
  await page.goto(`${core.url}/#/devices/${battery.id}`);
  await showTechnik(page);
  const hint = page.getByTestId("connection").getByTestId("open-functions");
  await expect(hint).toContainText("Diese Verbindung kann noch ein Gerät „Erzeuger“ tragen.");
  await hint.getByRole("button", { name: "Gerät anlegen" }).click();
  const dialog = page.getByRole("dialog", { name: "Weiteres Gerät an Speichersystem" });
  const block = dialog.locator("[data-block='0']");
  await expect(block.getByRole("radio", { name: "Erzeuger" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(block.getByLabel("Name")).toHaveValue("Speichersystem Erzeuger");
  await expect(dialog.locator("[data-block]")).toHaveCount(1);
  await dialog.getByRole("button", { name: "Gerät anlegen" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(hint).toHaveCount(0);

  // Danach ist die Zeile weg und die Übersicht zeigt die PV
  await page.goto(`${core.url}/#/devices`);
  await expect(page.locator("[data-asset=speichersystem-erzeuger]")).toBeVisible();
  await expect(page.locator(`[data-device=${battery.device}]`)).toHaveCount(0);
  await page.goto(`${core.url}/#/overview`);
  await expect(pv).toBeVisible();
});

test("ohne Anmeldung: Liste und Detail ohne Admin-Aktionen und ohne Modus-Schalter", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  await plant(page, core);
  await page.context().clearCookies();
  await page.goto(`${core.url}/#/devices`);
  await page.reload();

  const row = page.locator("[data-asset=trockner]");
  await expect(row).toBeVisible();
  await expect(row.getByRole("radio")).toHaveCount(0);
  await expect(row.getByRole("button", { name: /^Modus von/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Gerät hinzufügen" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reihenfolge" })).toHaveCount(0);

  await page.goto(`${core.url}/#/devices/trockner`);
  await expect(page.getByTestId("now")).toBeVisible();
  await expect(page.getByTestId("now").getByRole("radio")).toHaveCount(0);
  await expect(page.getByTestId("switchable").getByRole("switch")).toBeDisabled();
  await showTechnik(page);
  await expect(page.getByTestId("connection")).toBeVisible();
  await expect(page.getByRole("button", { name: "Bearbeiten" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Gerät entfernen" })).toHaveCount(0);
});

test("Technik bleibt nach Neuladen eingeblendet", async ({ page, core }) => {
  await login(page, core, "/login");
  await plant(page, core);
  await page.goto(`${core.url}/#/devices/trockner`);
  const toggle = page.getByTestId("technik").getByRole("button", { name: "Einblenden" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("datapoints")).toBeHidden();

  const technik = await showTechnik(page);
  const datapoints = page.getByTestId("datapoints");
  await expect(datapoints.locator("tr.grp[data-capability='switch@1']")).toBeVisible();
  await page.reload();
  await expect(technik.getByRole("button", { name: "Ausblenden" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(page.getByTestId("connection")).toBeVisible();

  await technik.getByRole("button", { name: "Ausblenden" }).click();
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("Wallbox zeigt Fahrzeugstatus", async ({ page, core }) => {
  await login(page, core, "/login");
  const api = voltgateApi(page, core.url);
  await api.createAsset({ device: sim("sim-grid", "Netzzähler"), function: "grid", name: "Netz" });
  await api.createAsset({
    ...{ device: sim("sim-charger", "Wallbox", { connected: false }), function: "consumer" },
    ...{ name: "Wallbox", switchable: true },
  });
  await page.goto(`${core.url}/#/devices/wallbox`);
  await expect(page.getByTestId("vehicle")).toHaveText("Kein Fahrzeug angesteckt");
  await expect(page.getByTestId("now").getByTestId("pill")).toContainText("Smart");
});

test("mobil: Karten je Raum, Modus über die Knöpfe in der Karte, Zeile öffnet das Detail", async ({
  page,
  core,
}) => {
  test.skip(!isMobile(), "Karten nur auf dem Telefon");
  await login(page, core, "/login");
  const api = await plant(page, core);
  await page.goto(`${core.url}/#/devices`);

  const cellar = page.locator("voltgate-card[data-group=keller]");
  await expect(cellar.locator("voltgate-device-row")).toHaveCount(2);
  const dryer = cellar.locator("voltgate-device-row[data-asset=trockner]");
  // Der Knopf ⏻ schaltet, ohne das Detail zu öffnen
  await dryer.getByRole("button", { name: "An", exact: true }).click();
  await expect.poll(async () => (await consumer(api, "trockner"))?.mode).toBe("on");
  await expect(page).toHaveURL(/#\/devices$/);

  await cellar
    .locator("voltgate-device-row[data-asset=pumpe]")
    .click({ position: { x: 40, y: 20 } });
  await expect(page).toHaveURL(/#\/devices\/pumpe$/);
  await expect(page.getByTestId("now")).toContainText("Nur Messen.");
});

test("mobil: „Gerät hinzufügen“ als Vollbild-Sheet mit „Schritt n von 3“", async ({
  page,
  core,
}) => {
  test.skip(!isMobile(), "Sheet nur auf dem Telefon");
  await login(page, core, "/devices/new");
  const dialog = addDialog(page);
  await expect(dialog).toHaveAttribute("full", "");
  await expect(dialog.getByTestId("step-of")).toHaveText("Schritt 1 von 3");
  await pickMaker(page, "Simulator", "Simulierte Steckdose");
  await expect(dialog.getByTestId("step-of")).toHaveText("Schritt 2 von 3");
  await dialog.getByTestId("sheet-back").click();
  await expect(dialog.getByTestId("step-of")).toHaveText("Schritt 1 von 3");
  await dialog.getByTestId("sheet-back").click();
  await expect(page).toHaveURL(/#\/devices$/);
  await expect(dialog).toHaveCount(0);
});

test.describe("im Zeitraffer", () => {
  test.use({ coreArgs: ["--time-scale", "10"] });

  test("Gerätedetail: Fehlermodus stale zeigt veraltete Werte", async ({ page, core }) => {
    await login(page, core, "/login");
    const api = voltgateApi(page, core.url);
    const house = await api.createAsset({
      ...{ device: sim("sim-house", "Hauslast"), function: "consumer", name: "Haus" },
    });
    await page.goto(`${core.url}/#/devices/${house.id}`);
    await showTechnik(page);
    const datapoints = page.getByTestId("datapoints");
    const power = datapoints.locator("tr[data-capability='meter.power@1'][data-key=power]");
    await expect(power.locator("voltgate-value")).toBeVisible();
    await expect(power.locator("[data-quality]")).toHaveCount(0);

    const stale = sameOrigin(core, { config: { fault: "stale" } });
    const put = await page.request.put(`${core.url}/api/v1/devices/${house.device}`, stale);
    expect(put.ok()).toBe(true);
    // 30 s ohne Meldung sind im Zeitraffer 3 s
    await expect(power.locator("[data-quality=stale]")).toHaveText("Veraltet", {
      timeout: 10_000,
    });
  });
});
