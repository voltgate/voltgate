// Haus: Standort mit Hausname und Sonnenzeiten, Adresssuche, Karte und „Wer nutzt den Standort?“
// (über den Fake-Geocoder), Etagen und Räume (Desktop im Panel, mobil im Sheet), Elektrik mit
// Stromkreis, Auslastung und Baum, Vergütung für Einspeisung
import type { Page } from "@playwright/test";
import type { SystemSettings } from "@voltgate/sdk/schema";
import { addonZip } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, isMobile, login, navLink, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Zeile einer Etage (`kg`, `eg`, `og` …) bzw. `outside` */
const row = (page: Page, floor: string) => page.locator(`[data-floor="${floor}"]`);

test("Standort: Hausname im Haus-Chip und in der Übersicht, Sonnenzeiten nach Breite und Länge", async ({
  page,
  core,
}) => {
  await login(page, core, "/house");
  await expect(page).toHaveURL(/#\/house\/location$/);
  await expect(page.getByTestId("sun")).toContainText("Trag Breite und Länge ein");

  await page.getByLabel("Name des Hauses").fill("Haus Lindenweg");
  await page.getByLabel("Adresse").fill("Lindenweg 12, 79117 Freiburg");
  await page.getByLabel("Breitengrad").fill("47.99");
  await page.getByLabel("Längengrad").fill("7.88");
  await page.locator("select[name=timezone]").selectOption("Europe/Berlin");
  await expect(page.getByTestId("sun")).toContainText(/Sonnenaufgang \d\d:\d\d/);
  await expect(page.getByTestId("sun")).toContainText(/Sonnenuntergang \d\d:\d\d/);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("status")).toHaveText("Standort gespeichert.");

  if (!isMobile()) await expect(page.getByTestId("house-name")).toHaveText("Haus Lindenweg");
  await navLink(page, "Übersicht").click();
  await expect(page.locator('[slot="subtitle"]')).toContainText(/^Haus Lindenweg · /);

  // Nach dem Neuladen steht alles wieder in den Feldern
  await page.goto(`${core.url}/#/house/location`);
  await expect(page.getByLabel("Name des Hauses")).toHaveValue("Haus Lindenweg");
  await expect(page.getByLabel("Adresse")).toHaveValue("Lindenweg 12, 79117 Freiburg");
});

test("Standort ohne Adresssuche: kein Knopf „Suchen“, Breite und Länge als Felder, keine Karte", async ({
  page,
  core,
}) => {
  await login(page, core, "/house/location");
  await expect(page.getByText("Suche nicht eingerichtet · Koordinaten von Hand")).toBeVisible();
  await expect(page.getByRole("button", { name: "Suchen" })).toHaveCount(0);
  await expect(page.getByLabel("Breitengrad")).toBeVisible();
  await expect(page.locator("voltgate-location-map")).toHaveCount(0);
});

test.describe("mit Fake-Geocoder", () => {
  test.use({ coreGeo: true });

  test("Standort: Adresse suchen, Treffer wählen, Zeitzone vorgeschlagen, Pin verschieben, speichern", async ({
    page,
    core,
  }) => {
    await login(page, core, "/house/location");
    await page.locator("select[name=timezone]").selectOption("America/New_York");
    await page.getByLabel("Adresse").fill("Lindenweg 12");
    await page.getByLabel("Adresse").press("Enter");
    const hits = page.getByRole("listbox", { name: "Treffer" });
    await expect(hits.getByRole("option")).toHaveCount(2);
    await hits.getByRole("option").filter({ hasText: "Freiburg" }).click();

    await expect(page.getByTestId("coordinates")).toContainText("47,98731° N");
    await expect(page.getByTestId("coordinates")).toContainText("7,88294° O");
    await expect(page.locator("select[name=timezone]")).toHaveValue("Europe/Berlin");
    await expect(page.getByTestId("timezone-hint")).toContainText(
      "Aus dem Standort vorgeschlagen.",
    );
    expect(core.geo?.requests.find((r) => r.path === "/search")).toMatchObject({
      q: "Lindenweg 12",
      userAgent: expect.stringMatching(
        /^voltgate\/\S+ \(\+https:\/\/github\.com\/voltgate\/voltgate\)$/,
      ),
    });

    // Karte: Kacheln vom Fake, Attribution, Pin per Pfeiltaste nach Osten
    await expect(page.getByRole("link", { name: "© OpenStreetMap-Mitwirkende" })).toBeVisible();
    await expect(page.locator("voltgate-location-map img.tile").first()).toHaveAttribute(
      "referrerpolicy",
      "origin",
    );
    await page.getByRole("button", { name: /Standort auf der Karte/ }).press("ArrowRight");
    await expect(page.getByTestId("coordinates")).not.toContainText("7,88294° O");

    await page.getByRole("button", { name: "Speichern" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Standort gespeichert." }),
    ).toBeVisible();
    const saved = await page.request.get(`${core.url}/api/v1/settings/system`);
    const settings = (await saved.json()) as SystemSettings;
    expect(settings).toMatchObject({ latitude: 47.98731, timezone: "Europe/Berlin" });
    expect(settings.longitude).toBeGreaterThan(7.88294);
    expect(settings.address).toContain("Lindenweg");
  });

  test("Standort: Fehler der Suche, Koordinaten von Hand, mobil einspaltig", async ({
    page,
    core,
  }) => {
    await login(page, core, "/house/location");
    await page.getByLabel("Adresse").fill("fehler");
    await page.getByRole("button", { name: "Suchen" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Die Adresssuche ist gerade nicht erreichbar.",
    );
    await page.getByRole("button", { name: "Koordinaten von Hand" }).click();
    await page.getByLabel("Breitengrad").fill("48.1");
    await expect(page.getByTestId("sun")).toContainText("Trag Breite und Länge ein");
    if (!isMobile()) return;
    const boxes = await Promise.all(
      ["voltgate-location-search", "voltgate-location-map"].map((el) =>
        page.locator(el).boundingBox(),
      ),
    );
    expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y);
    expect(Math.abs(boxes[1]!.x - boxes[0]!.x)).toBeLessThan(40);
  });

  test("„Wer nutzt den Standort?“ zeigt Addons mit der Berechtigung", async ({ page, core }) => {
    await login(page, core, "/house/location");
    const users = page.getByTestId("location-users");
    // Der mitgelieferte Simulator (sim-weather) hat die Berechtigung, hello-worker ist noch nicht da
    await expect(users.locator("[data-addon=simulator]")).toContainText("nutzt Breite und Länge");
    await expect(users.locator("[data-addon=hello-worker]")).toHaveCount(0);
    const zip = addonZip("hello-worker");
    const upload = await page.request.post(`${core.url}/api/v1/addons`, {
      headers: { origin: core.url, "content-type": "application/zip" },
      data: zip.buffer,
    });
    expect(upload.ok()).toBe(true);
    await page.reload();
    const row = users.locator("[data-addon=hello-worker]");
    await expect(row).toContainText("nutzt Breite und Länge");
    await expect(row).toContainText("inaktiv");
    await expect(row).toHaveAttribute("href", "#/addons/hello-worker");
  });
});

test("Etagen & Räume: drei Etagen mit Keller, Raum anlegen, umbenennen, Löschen mit Gerät gesperrt", async ({
  page,
  core,
}) => {
  test.skip(isMobile(), "Panel nur auf dem Desktop");
  await login(page, core, "/house/rooms");
  const floors = page.getByTestId("floors");
  await expect(row(page, "eg")).toContainText("Erdgeschoss");

  // 1 → 3 Etagen, dann „unterste ist Keller“: KG, EG, OG
  await floors.getByRole("button", { name: "Erhöhen" }).click();
  await expect(row(page, "og")).toBeVisible();
  await floors.getByRole("button", { name: "Erhöhen" }).click();
  await expect(row(page, "og2")).toContainText("2. OG");
  await floors.getByRole("switch", { name: "unterste ist Keller" }).click();
  await expect(floors.locator("[data-floor]")).toHaveCount(3);
  await expect(floors.locator("[data-floor] .fl b")).toHaveText(["OG", "EG", "KG"]);

  // Raum im EG anlegen: Panel rechts
  await row(page, "eg").getByRole("button", { name: "Raum" }).click();
  const panel = page.getByTestId("room-panel");
  await expect(panel).toContainText("Neuer Raum");
  await panel.getByLabel("Name").fill("Wohnzimmer");
  await expect(panel.getByLabel("Etage")).toHaveValue("eg");
  await panel.getByRole("radio", { name: "Wohnen" }).click();
  await panel.getByRole("button", { name: "Raum anlegen" }).click();
  const tile = row(page, "eg").locator('[data-room="wohnzimmer"]');
  await expect(tile).toContainText("Wohnzimmer");
  await expect(tile).toContainText("0 Geräte");
  await expect(panel).toContainText("Raum: Wohnzimmer");
  await expect(panel.getByRole("radio", { name: "Wohnen" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Umbenennen und in den Keller verschieben
  await panel.getByLabel("Name").fill("Hobbyraum");
  await panel.getByLabel("Etage").selectOption("kg");
  await panel.getByRole("button", { name: "Übernehmen" }).click();
  await expect(row(page, "kg").locator('[data-room="wohnzimmer"]')).toContainText("Hobbyraum");

  // Etage umbenennen
  await row(page, "og").getByRole("button", { name: "Obergeschoss umbenennen" }).click();
  await page.getByLabel("Name der Etage").fill("Dachgeschoss");
  await page.getByRole("dialog").getByRole("button", { name: "Übernehmen" }).click();
  await expect(row(page, "og")).toContainText("Dachgeschoss");

  // Mit einem Gerät im Raum ist „Raum löschen“ gesperrt
  const sim = { type: "sim-switch", name: "Werkbank", config: { power: 500 } };
  await createAsset(page, core, sim, { function: "consumer", room: "wohnzimmer" });
  await page.reload();
  await row(page, "kg").locator('[data-room="wohnzimmer"]').click();
  await expect(panel.getByTestId("room-devices")).toContainText("Werkbank");
  await expect(panel.getByRole("button", { name: "Raum löschen" })).toBeDisabled();
  await expect(panel).toContainText("Verschiebe erst die Geräte");
  await expect(row(page, "kg").locator('[data-room="wohnzimmer"]')).toContainText("1 Gerät");
});

test("mobil: Raum im Sheet anlegen", async ({ page, core }) => {
  test.skip(!isMobile(), "Sheet nur auf dem Telefon");
  await login(page, core, "/house/rooms");
  await row(page, "outside").getByRole("button", { name: "Bereich" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Raum hinzufügen");
  await sheet.getByLabel("Name").fill("Garten");
  await expect(sheet.getByRole("radio", { name: "Außen" })).toHaveAttribute("aria-checked", "true");
  await sheet.getByRole("radio", { name: "EG" }).click();
  await sheet.getByRole("radio", { name: "Außen" }).click();
  await sheet.getByRole("radio", { name: "Terrasse" }).click();
  await sheet.getByRole("button", { name: "Raum anlegen" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row(page, "outside").locator('[data-room="garten"]')).toContainText("Garten");
});

test.describe("Elektrik", () => {
  /** Sonniger Junitag, 11 Uhr Ortszeit; 1 s echte Zeit = 1 min Core-Zeit */
  const START = new Date(2026, 5, 21, 11, 0).toISOString();
  test.use({ coreArgs: ["--time-scale", "60", "--start-time", START] });

  /** Netz, PV und eine Wallbox im Modus „An“; Regelung ohne Schattenbetrieb */
  async function plant(page: Page, core: StartedCore) {
    const sim = (type: string, name: string, config = {}) => ({ type, name, config });
    await createAsset(page, core, sim("sim-grid", "Netzzähler"), { function: "grid" });
    await createAsset(page, core, sim("sim-pv", "PV", { kwp: 16 }), { function: "producer" });
    const box = sim("sim-charger", "Wallbox");
    await createAsset(page, core, box, { function: "consumer", switchable: true });
    const put = async (path: string, data: object) => {
      const response = await page.request.put(`${core.url}${path}`, sameOrigin(core, data));
      expect(response.ok(), await response.text()).toBe(true);
    };
    await put("/api/v1/control/settings", { dryRun: false });
    await put("/api/v1/consumers/wallbox/mode", { mode: "on" });
  }

  const circuitRow = (page: Page, id: string) => page.locator(`[data-circuit="${id}"]`);

  async function reasonOf(page: Page, core: StartedCore): Promise<string | undefined> {
    const response = await page.request.get(`${core.url}/api/v1/consumers/wallbox`);
    const detail = (await response.json()) as { consumer: { reason: { key: string } | null } };
    return detail.consumer.reason?.key;
  }

  test("Kreis anlegen, Wallbox zuordnen, Grenze begrenzt die Wallbox, Baum und Löschen gesperrt", async ({
    page,
    core,
  }) => {
    test.skip(isMobile(), "Desktop; mobil siehe Sheet");
    await login(page, core, "/login");
    await plant(page, core);
    await page.goto(`${core.url}/#/house/electric`);
    const grid = page.getByTestId("grid");
    await expect(grid.getByRole("link", { name: "Netzzähler" })).toHaveAttribute(
      "href",
      "#/devices/netzzahler",
    );
    await expect(grid).toContainText("ohne Grenze");

    // Kreis „Garage“ mit 6 A je Phase anlegen
    await page.getByRole("button", { name: "Stromkreis anlegen" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Erst speichern, dann Geräte zuordnen.");
    await dialog.getByLabel("Name").fill("Garage");
    await dialog.getByLabel("Strom je Phase (A)").fill("6");
    await dialog.getByRole("button", { name: "Sichern" }).click();
    await expect(dialog).toHaveCount(0);
    const garage = circuitRow(page, "garage");
    await expect(garage).toContainText("6 A je Phase · keine Geräte");

    // Wallbox zuordnen; danach ist „Löschen“ gesperrt
    await garage.click();
    await expect(dialog).toContainText("Stromkreis: Garage");
    await dialog.locator("select[name=assign]").selectOption("wallbox");
    await dialog.getByRole("button", { name: "Gerät zuordnen" }).click();
    await expect(dialog.getByTestId("circuit-devices")).toContainText("Wallbox");
    await expect(dialog.getByRole("button", { name: "Löschen" })).toBeDisabled();
    await expect(dialog).toContainText("Nimm erst die Geräte und Unterkreise heraus");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // Die Grenze greift: die Wallbox lädt mit 6 statt 16 A, Badge „voll“
    await expect(garage).toContainText("Wallbox");
    await expect(garage.locator("voltgate-badge")).toHaveText("voll", { timeout: 15_000 });
    // Ohne eigenen Zähler: L1–L3 aus der dreiphasigen Wallbox abgeleitet
    await expect(garage.locator("voltgate-phase-bars .row")).toHaveCount(3);
    await expect(garage.locator("voltgate-phase-bars .hint")).toHaveText(
      "geschätzt aus den Geräten",
    );
    // Netzanschluss als oberste Zeile der Stromkreise, der Baum mit Icon je Knoten
    await expect(circuitRow(page, "grid")).toContainText("ohne Grenze · Netzzähler");
    await expect(
      page.getByTestId("tree").locator('li[data-type="grid"] voltgate-icon'),
    ).toHaveAttribute("name", "grid");
    await expect(page.getByTestId("tree")).toContainText("Garage");
    await expect(page.getByTestId("tree").locator('li[data-type="consumer"]')).toContainText(
      "Wallbox",
    );

    // Unter dem Mindeststrom bleibt sie aus, mit der Begründung
    await garage.click();
    await dialog.getByLabel("Strom je Phase (A)").fill("4");
    await dialog.getByRole("button", { name: "Sichern" }).click();
    await expect
      .poll(() => reasonOf(page, core), { timeout: 15_000 })
      .toBe("core.reason.circuitLimit");
  });

  test("Vergütung für Einspeisung eintragen: Karte und Übersicht zeigen den Satz", async ({
    page,
    core,
  }) => {
    await login(page, core, "/login");
    // Ohne Verbraucher geht die PV ganz ins Netz
    const sim = (type: string, name: string, config = {}) => ({ type, name, config });
    await createAsset(page, core, sim("sim-grid", "Netzzähler"), { function: "grid" });
    await createAsset(page, core, sim("sim-pv", "PV", { kwp: 16 }), { function: "producer" });
    await page.goto(`${core.url}/#/house/electric`);
    const grid = page.getByTestId("grid");
    await expect(grid.getByTestId("feed-in")).toHaveText("nicht eingetragen");

    await grid.getByRole("button", { name: "Bearbeiten" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Ohne Abzug für Zeiten mit negativen Börsenpreisen.");
    await dialog.getByLabel("Von Anfang an (ct/kWh)").fill("7.7");
    await dialog.getByRole("button", { name: "Neuer Satz ab …" }).click();
    await dialog.getByLabel("Ab", { exact: true }).fill("2029-06-01");
    await dialog.getByLabel("ct/kWh", { exact: true }).fill("7.31");
    await dialog.getByRole("button", { name: "Sichern" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(grid.getByTestId("feed-in")).toHaveText("7,70 ct/kWh");
    await expect(grid).toContainText("Einspeisung");

    await navLink(page, "Übersicht").click();
    await expect(page.locator("[data-kpi=grid]")).toHaveAttribute("note", "Einspeisung · 7,70 ct");
  });

  test("mobil: Stromkreis im Sheet anlegen", async ({ page, core }) => {
    test.skip(!isMobile(), "Sheet nur auf dem Telefon");
    await login(page, core, "/house/electric");
    await page.getByRole("button", { name: "Stromkreis anlegen" }).click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel("Name").fill("Keller");
    await sheet.getByLabel("Leistung (kW)").fill("3.5");
    await sheet.getByRole("button", { name: "Sichern" }).click();
    await expect(sheet).toHaveCount(0);
    await expect(circuitRow(page, "keller")).toContainText("3,5 kW · keine Geräte");
    await expect(page.getByTestId("tree")).toContainText("Keller");
  });
});
