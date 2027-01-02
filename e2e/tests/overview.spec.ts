// Übersicht mit dem Simulator: Kennzahlen, Energiefluss mit vier Knoten und Fokus auf „Verbrauch“, Moduswechsel in „Favoriten &
// Aktiv“ über die Knöpfe ⏻ und ☀, „Alle Geräte“, Anordnen per Drag-and-Drop je Benutzer; nach dem Ein- und
// Ausklappen der Seitenleiste passen die Karten wieder in ihre Zellen;
// Favoriten mit dem Stern in Liste und Detail, anonym nur lesen, für Admin und User dieselbe Karte:
// Favoriten bzw. geregelte Verbraucher oben, laufende darunter, am Desktop so hoch wie der
// Energiefluss; Wetter aus `sim-weather` in der Unterzeile; der Name eines Verbrauchers öffnet das
// Popup „Verhalten im Modus Smart“ samt Zeitleiste der Strategie Strompreis
import type { Page } from "@playwright/test";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { addonZip } from "../helpers/addon-zip.js";
import { expect, test } from "../helpers/fixtures.js";
import {
  createAsset,
  createDevice,
  isMobile,
  login,
  sameOrigin,
  userContext,
} from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";

/** Sonniger Junitag, 11 Uhr Ortszeit */
const START = new Date(2026, 5, 21, 11, 0).toISOString();
test.use({ coreArgs: ["--time-scale", "60", "--start-time", START] });

/** Netz, PV, Batterie, Hauslast und ein Trockner (schaltbar) */
async function plant(page: Page, core: StartedCore) {
  const sim = (type: string, name: string, config = {}) => ({ type, name, config });
  await createAsset(page, core, sim("sim-grid", "Netzzähler"), { function: "grid", name: "Netz" });
  await createAsset(page, core, sim("sim-pv", "Dach", { kwp: 6 }), { function: "producer" });
  await createAsset(page, core, sim("sim-battery", "Speicher"), {
    ...{ function: "storage", switchable: true },
  });
  await createAsset(page, core, sim("sim-house", "Hauslast"), { function: "consumer" });
  await createAsset(page, core, sim("sim-switch", "Trockner", { power: 1000 }), {
    ...{ function: "consumer", switchable: true },
  });
}

async function mode(page: Page, core: StartedCore): Promise<string | undefined> {
  const detail = await page.request.get(`${core.url}/api/v1/consumers/trockner`);
  return ((await detail.json()) as { consumer?: { mode: string } }).consumer?.mode;
}

test("Kennzahlen und Energiefluss zeigen die Werte der Anlage", async ({ page, core }) => {
  await login(page, core, "/login");
  await plant(page, core);
  const kpis = page.locator("voltgate-kpi");
  await expect(kpis).toHaveCount(4);
  for (const id of ["pv", "consumption", "battery", "grid"]) {
    await expect(page.locator(`voltgate-kpi[data-kpi=${id}]`)).not.toHaveAttribute("value", "–");
  }
  for (const id of ["pv", "grid", "consumption", "battery"]) {
    await expect(page.locator(`g[data-node=${id}]`)).toBeVisible();
  }
  await expect(page.getByTestId("today")).toBeVisible();
});

test("Fällt die PV aus, zeigen Kacheln und Energiefluss „veraltet“", async ({ page, core }) => {
  await login(page, core, "/login");
  await plant(page, core);
  const kpi = (id: string) => page.locator(`voltgate-kpi[data-kpi=${id}]`);
  // Erst mit Leistung ausfallen: Unter 50 W gilt PV als nachts abgeschaltet
  await expect(kpi("pv")).toHaveAttribute("value", /kW/);
  const api = voltgateApi(page, core.url);
  const { assets } = await api.get<{ assets: { name: string; device: string }[] }>(
    "/api/v1/assets",
  );
  const pv = assets.find((asset) => asset.name === "Dach")?.device;
  const fault = (value: string) =>
    api.post(`/api/v1/addons/simulator/routes/fault/${pv}`, { fault: value });
  await fault("timeout");
  for (const id of ["pv", "consumption"]) {
    await expect(kpi(id)).toHaveAttribute("warning", "veraltet");
    await expect(kpi(id)).not.toHaveAttribute("value", "–");
    await expect(page.locator("view-overview-flow").getByText("veraltet")).toHaveCount(2);
  }
  await expect(kpi("grid")).toHaveAttribute("warning", "");
  await fault("none");
  for (const id of ["pv", "consumption"]) await expect(kpi(id)).toHaveAttribute("warning", "");
});

test("Klick auf den Ring „Verbrauch“ zeigt die aktiven Geräte", async ({ page, core }) => {
  test.skip(isMobile(), "auf dem Telefon ohne Fokus");
  await login(page, core, "/login");
  await plant(page, core);
  const focus = page.getByTestId("flow-focus");
  await expect(focus).toHaveAttribute("aria-expanded", "false");
  await focus.click();
  await expect(focus).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("g[data-device=rest]")).toBeVisible();
  await focus.click();
  await expect(focus).toHaveAttribute("aria-expanded", "false");
});

test("Wetter aus sim-weather steht in der Unterzeile", async ({ page, core }) => {
  await login(page, core, "/login");
  await createDevice(page, core, "sim-weather", "Wetter");
  const weather = page.locator('[slot="subtitle"]').getByTestId("weather");
  // Szenario „sonnig“ um 11 Uhr: „Sonnig“ mit der Quelle „Simulator“ als Text
  await expect(weather).toContainText(/Sonnig, \d+ °C · Simulator/);
  await expect(weather.locator("a")).toHaveCount(0);
});

test("Moduswechsel in „Favoriten & Aktiv“ ändert den Verbraucher", async ({ page, core }) => {
  await login(page, core, "/login");
  await plant(page, core);
  const row = page.locator("voltgate-device-row[data-consumer=trockner]");
  await expect(row).toBeVisible();
  // ⏻ schaltet an, ein zweiter Klick auf denselben Knopf aus
  const power = row.getByRole("button", { name: "An", exact: true });
  await power.click();
  await expect.poll(() => mode(page, core)).toBe("on");
  await expect(power).toHaveAttribute("aria-pressed", "true");
  await power.click();
  await expect.poll(() => mode(page, core)).toBe("off");
});

test("„Favoriten & Aktiv“ ist am Desktop so hoch wie der Energiefluss", async ({ page, core }) => {
  test.skip(isMobile(), "mobil untereinander");
  await login(page, core, "/login");
  await plant(page, core);
  await expect(page.locator("voltgate-device-row[data-asset=trockner]")).toBeVisible();
  const height = (selector: string) =>
    page.locator(selector).evaluate((el) => Math.round(el.getBoundingClientRect().height));
  const flow = await height('[data-sort-key="flow"]');
  expect(flow).toBeGreaterThan(200);
  expect(await height('[data-testid="active"]')).toBe(flow);
});

test("„Favoriten & Aktiv“ zeigt am Desktop fünf Geräte und darunter „Außerdem an“", async ({
  page,
  core,
}) => {
  test.skip(isMobile(), "mobil feste Zahl an Zeilen");
  await login(page, core, "/login");
  await plant(page, core);
  for (const name of [
    "Kühlschrank",
    "Server",
    "Aquarium",
    "Router",
    "Gefriertruhe",
    "Teichpumpe",
  ]) {
    const device = { type: "sim-house", name, config: {} };
    await createAsset(page, core, device, { function: "consumer", name });
  }
  const starred = await page.request.put(
    `${core.url}/api/v1/favorites/trockner`,
    sameOrigin(core, {}),
  );
  expect(starred.status(), await starred.text()).toBe(200);
  const card = page.getByTestId("active");
  await expect(card.getByTestId("others")).toBeVisible();
  await expect.poll(async () => (await rowsOf(page, "active")).length).toBe(5);
  // Die letzte Zeile und „Außerdem an“ stehen ganz in der Karte
  const box = (el: Element) => el.getBoundingClientRect().bottom;
  const bottom = await card.evaluate(box);
  expect(await card.locator(".note").evaluate(box)).toBeLessThanOrEqual(bottom);
  // Auch im schmalen Fenster: Der Status bleibt einzeilig und schiebt nichts aus der Karte
  await page.setViewportSize({ width: 920, height: 800 });
  await expect.poll(async () => (await rowsOf(page, "active")).length).toBe(5);
  const narrow = await card.evaluate(box);
  expect(await card.locator(".note").evaluate(box)).toBeLessThanOrEqual(narrow);
});

test("mobil so breit wie der Bildschirm, Karten in der Reihenfolge des Desktops", async ({
  page,
  core,
}) => {
  test.skip(!isMobile(), "nur auf dem Telefon");
  await login(page, core, "/login");
  await plant(page, core);
  // Viele laufende Geräte: „Außerdem an“ ist länger als der Bildschirm breit
  for (const name of ["Weihnachtsbaum", "Wärmepumpe", "Kühlschrank", "Server", "Aquarium"]) {
    const device = { type: "sim-house", name, config: {} };
    await createAsset(page, core, device, { function: "consumer", name });
  }
  await expect(page.getByTestId("others")).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  const top = (selector: string) =>
    page.locator(selector).evaluate((el) => el.getBoundingClientRect().top);
  const flow = await top('[data-sort-key="flow"]');
  expect(await top('[data-testid="active"]')).toBeGreaterThan(flow);
  expect(await top('[data-testid="today"]')).toBeGreaterThan(await top('[data-testid="active"]'));
});

test("„Alle Geräte“ in „Favoriten & Aktiv“ führt zur Geräteliste", async ({ page, core }) => {
  await login(page, core, "/login");
  await plant(page, core);
  await page.getByTestId("active").getByRole("button", { name: "Alle Geräte" }).click();
  await expect(page).toHaveURL(/#\/devices$/);
  await expect(page.locator("[data-asset=trockner]")).toBeVisible();
});

/** hello-worker mit seiner Dashboard-Karte installieren und aktivieren */
async function installHello(page: Page, core: StartedCore) {
  const zip = addonZip("hello-worker");
  const upload = await page.request.post(`${core.url}/api/v1/addons`, {
    data: zip.buffer,
    headers: { origin: core.url, "content-type": zip.mimeType },
  });
  expect(upload.status(), await upload.text()).toBe(201);
  const enable = sameOrigin(core, { enabled: true, confirm: true });
  await page.request.put(`${core.url}/api/v1/addons/hello-worker/enabled`, enable);
}

/** Schlüssel einer Gruppe in der Reihenfolge der Seite */
function sortKeys(page: Page, group: string) {
  return page
    .locator(`[data-sort-group="${group}"]`)
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.sortKey));
}

/**
 * Mit der Maus vor (bzw. mit `after` hinter) das Ziel ziehen; vor dem Loslassen zeigt die Linie den
 * Landeplatz
 */
async function dragBefore(
  page: Page,
  source: string,
  target: string,
  grab = { x: 20, y: 12 },
  after = false,
) {
  const from = await page.locator(source).boundingBox();
  const to = await page.locator(target).boundingBox();
  if (!from || !to) throw new Error(`${source} oder ${target} nicht sichtbar`);
  await page.mouse.move(from.x + grab.x, from.y + grab.y);
  await page.mouse.down();
  await page.mouse.move(after ? to.x + to.width - 8 : to.x + 8, to.y + 8, { steps: 8 });
  await expect(page.getByTestId("drop-line")).toBeVisible();
  await page.mouse.up();
  await expect(page.getByTestId("drop-line")).toHaveCount(0);
}

test("Seitenleiste: Haus-Chip führt zur Übersicht, nach Ein- und Ausklappen passen die Karten", async ({
  page,
  core,
}) => {
  test.skip(isMobile(), "Seitenleiste nur am Desktop");
  await login(page, core, "/login");
  await installHello(page, core);
  await page.goto(`${core.url}/#/devices`);
  await page.getByTestId("house-chip").click();
  await expect(page).toHaveURL(/#\/overview$/);
  const cell = page.locator('[data-sort-key="hello-worker/hello-worker-card"]');
  const card = page.locator("hello-worker-card voltgate-card");
  await expect(card).toBeVisible();
  const width = async (locator: typeof card) =>
    Math.round((await locator.boundingBox())?.width ?? 0);
  const before = await width(cell);
  await page.getByRole("button", { name: "Leiste einklappen" }).click();
  await expect.poll(() => width(card)).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Leiste ausklappen" }).click();
  // Die Leiste der Karte folgt ihrer Breite in Pixeln; sie darf die Karte nicht breit halten
  await expect.poll(() => width(cell)).toBe(before);
  await expect.poll(() => width(card)).toBe(before);
});

test("Anordnen: Kennzahlen, Karten und Favoriten per Drag-and-Drop, je Benutzer dauerhaft", async ({
  page,
  core,
  browser,
}) => {
  test.skip(isMobile(), "Anordnen nur am Desktop");
  await login(page, core, "/login");
  await plant(page, core);
  await installHello(page, core);
  const api = voltgateApi(page, core.url);
  for (const id of ["dach", "trockner"]) await api.put(`/api/v1/favorites/${id}`, {});
  await page.goto(`${core.url}/#/overview`);
  await expect(page.getByTestId("hello-greeting")).toBeVisible();
  await expect.poll(() => sortKeys(page, "kpis")).toEqual(["pv", "consumption", "battery", "grid"]);
  await expect
    .poll(() => sortKeys(page, "cards"))
    .toEqual(["lead", "hello-worker/hello-worker-card"]);
  await expect(page.locator('[draggable="true"]')).toHaveCount(0);

  await page.getByTestId("arrange").click();
  await expect(page.getByTestId("arrange")).toHaveText("Fertig");
  await dragBefore(page, '[data-sort-key="grid"]', '[data-sort-key="pv"]');
  await expect.poll(() => sortKeys(page, "kpis")).toEqual(["grid", "pv", "consumption", "battery"]);
  // Am Kopf der Karte greifen, nicht an einer Gerätezeile
  await dragBefore(page, '[data-sort-key="active"]', '[data-sort-key="flow"]');
  await expect.poll(() => sortKeys(page, "main")).toEqual(["active", "flow"]);
  // „Heute“ selbst greifen und hinter die Karte des Addons ziehen
  const hello = '[data-sort-key="hello-worker/hello-worker-card"]';
  await dragBefore(page, "view-overview-today", hello, { x: 20, y: 12 }, true);
  await expect
    .poll(() => sortKeys(page, "cards"))
    .toEqual(["hello-worker/hello-worker-card", "lead"]);
  await dragBefore(
    page,
    "voltgate-device-row[data-asset=trockner]",
    "voltgate-device-row[data-asset=dach]",
    {
      x: 60,
      y: 12,
    },
  );
  await expect.poll(() => rowsOf(page, "active")).toEqual(["trockner", "dach", "hauslast"]);
  await page.getByTestId("arrange").click();
  await expect(page.locator('[draggable="true"]')).toHaveCount(0);

  // Dauerhaft: nach dem Neuladen dieselbe Anordnung
  await page.reload();
  await expect.poll(() => sortKeys(page, "kpis")).toEqual(["grid", "pv", "consumption", "battery"]);
  await expect.poll(() => sortKeys(page, "main")).toEqual(["active", "flow"]);
  await expect
    .poll(() => sortKeys(page, "cards"))
    .toEqual(["hello-worker/hello-worker-card", "lead"]);
  await expect.poll(() => rowsOf(page, "active")).toEqual(["trockner", "dach", "hauslast"]);

  // Ohne Anmeldung die Standard-Anordnung und kein „Anordnen“
  const anon = await browser.newContext();
  const reader = await anon.newPage();
  await reader.goto(`${core.url}/#/overview`);
  await expect(reader.getByTestId("read-only")).toBeVisible();
  await expect
    .poll(() => sortKeys(reader, "kpis"))
    .toEqual(["pv", "consumption", "battery", "grid"]);
  await expect.poll(() => sortKeys(reader, "main")).toEqual(["flow", "active"]);
  await expect(reader.getByTestId("arrange")).toHaveCount(0);
  await anon.close();
});

test("Name in „Favoriten & Aktiv“ öffnet „Verhalten im Modus Smart“", async ({
  page,
  core,
  browser,
}) => {
  await login(page, core, "/login");
  await plant(page, core);
  const dialog = await openOutlook(page, "trockner", "Trockner");
  await expect(dialog.getByTestId("outlook-reason")).toBeVisible();
  await expect(dialog.getByTestId("outlook-threshold")).toContainText("Schaltet ein");
  if (isMobile()) {
    // Angedocktes Blatt mit Griff: unten bündig und nur so hoch wie nötig
    const sheet = page.locator("voltgate-dialog[data-testid=outlook] dialog");
    const box = await sheet.evaluate((el) => {
      const { bottom, height } = el.getBoundingClientRect();
      return { gap: Math.round(innerHeight - bottom), share: height / innerHeight };
    });
    expect(box.gap).toBe(0);
    expect(box.share).toBeLessThanOrEqual(0.851);
    await expect(sheet.locator(".grab")).toBeVisible();
  }
  await expect(dialog.getByTestId("outlook-status")).toHaveText("Smart");
  await dialog.getByRole("button", { name: "Einstellungen ändern →" }).click();
  await expect(page).toHaveURL(/#\/devices\/trockner$/);

  await page.goto(`${core.url}/#/overview`);
  const meter = await openOutlook(page, "hauslast", "Hauslast");
  await expect(meter.getByTestId("outlook-locked")).toHaveAttribute(
    "heading",
    "Dieses Gerät misst nur, voltgate kann es nicht schalten.",
  );

  // Ohne Anmeldung dasselbe Popup, unten „Zum Gerät“
  const anon = await browser.newContext();
  const reader = await anon.newPage();
  await reader.goto(`${core.url}/#/overview`);
  const read = await openOutlook(reader, "trockner", "Trockner");
  await expect(read.getByRole("button", { name: "Zum Gerät →" })).toBeVisible();
  await anon.close();

  // Speicher ohne Strategie: Ladestand und was er gerade tut stehen im Inhalt. Als Favorit, sonst fehlt er in der Karte
  await voltgateApi(page, core.url).put("/api/v1/favorites/speicher", {});
  await page.goto(`${core.url}/#/overview`);
  await page.reload();
  const storage = await openOutlook(page, "speicher", "Speicher");
  await expect(storage.getByTestId("outlook-headline")).toHaveText("Die Batterie regelt selbst");
  await expect(storage.getByTestId("outlook-level")).toHaveText(
    /%\s*(ruht|(ent)?lädt mit .*W)\s*$/,
  );
  await expect(storage.getByTestId("outlook-status")).toHaveText("Eigenverbrauch");
});

test("Popup zeigt die Zeitleiste der Strategie Strompreis und den nächsten Lauf", async ({
  page,
  core,
}) => {
  await login(page, core, "/login");
  await plant(page, core);
  const api = voltgateApi(page, core.url);
  // sim-tariff legt die Stundenpreise in Europe/Berlin; die Anlage sonst in der Zeitzone des Systems
  await api.put("/api/v1/settings/system", { timezone: "Europe/Berlin" });
  await api.put("/api/v1/addons/strategy-tariff/enabled", { enabled: true, confirm: true });
  const prices = Array.from({ length: 24 }, (_, hour) => (hour === 23 ? 5 : 30));
  await createDevice(page, core, "sim-tariff", "Tarif", { prices });
  await api.put("/api/v1/strategies/strategy-tariff/tariff/targets/trockner", {
    ...{ enabled: true, config: { priceLimit: 10 } },
  });
  // Gleiche Route lädt die Systeminfo nicht neu: neu laden, damit die View Europe/Berlin kennt
  await page.goto(`${core.url}/#/overview`);
  await page.reload();
  const dialog = await openOutlook(page, "trockner", "Trockner");
  const section = dialog.locator(
    "[data-testid=outlook-strategy][data-key='strategy-tariff/tariff']",
  );
  await expect(section.getByRole("heading", { name: "Strompreis" })).toBeVisible();
  await expect(section).toContainText("Unter 10 ct/kWh");
  await expect(section.getByRole("img", { name: "Strompreis: an 23:00–00:00" })).toBeVisible();
  await expect(dialog.getByTestId("outlook-next")).toHaveText(
    "Nächster Lauf: heute 23:00 · Strompreis",
  );
});

/** Klickt auf den Namen eines Geräts in „Favoriten & Aktiv“ und liefert das Popup */
async function openOutlook(page: Page, id: string, name: string) {
  const row = page.locator(`voltgate-device-row[data-asset=${id}]`);
  await row.getByRole("button", { name: `${name}: Verhalten im Modus Smart` }).click();
  const dialog = page.getByRole("dialog", { name });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Zeilen einer Karte der Übersicht (`data-asset`) */
function rowsOf(page: Page, testId: string) {
  return page
    .getByTestId(testId)
    .locator("voltgate-device-row")
    .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.asset));
}

/** Stern: in der Tabelle (Desktop) bzw. „Favorit“ im Gerätedetail */
async function star(page: Page, core: StartedCore, id: string, inList: boolean) {
  if (inList) {
    await page.goto(`${core.url}/#/devices`);
    const cell = page.getByTestId("device-table").locator(`tr[data-asset=${id}] voltgate-star`);
    await cell.getByRole("button").click();
    await expect(cell.getByRole("button")).toHaveAttribute("aria-pressed", "true");
    await expect(page).toHaveURL(/#\/devices$/);
    return;
  }
  await page.goto(`${core.url}/#/devices/${id}`);
  const button = page.getByTestId("favorite").getByRole("button", { name: "Favorit" });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

test("Favoriten: Stern in Liste und Detail, anonym nur lesen, Jonas mit eigenen Karten", async ({
  page,
  core,
  browser,
}) => {
  await login(page, core, "/login");
  await plant(page, core);
  await star(page, core, "dach", !isMobile());
  await star(page, core, "trockner", false);
  await page.goto(`${core.url}/#/overview`);
  // Unter den Favoriten die laufende Hauslast; sie misst nur und hat weder Schalter noch Schloss
  await expect.poll(() => rowsOf(page, "active")).toEqual(["dach", "trockner", "hauslast"]);
  await expect(page.getByTestId("active").getByTestId("favorites-hint")).toHaveCount(0);
  const house = page.locator("voltgate-device-row[data-asset=hauslast]");
  await expect(house.getByTestId("locked")).toHaveCount(0);
  await expect(house.locator("voltgate-mode-buttons")).toHaveCount(0);
  // Favoriten tragen den Stern am Icon, die laufende Hauslast nicht
  const dryerRow = page.locator("voltgate-device-row[data-asset=trockner]");
  await expect(dryerRow.getByRole("img", { name: "Favorit" })).toBeVisible();
  await expect(house.getByRole("img", { name: "Favorit" })).toHaveCount(0);

  // Ohne Anmeldung: Favoriten des Admins, Modus mit Schloss, Pille „Nur lesen“
  const anon = await browser.newContext();
  const reader = await anon.newPage();
  await reader.goto(`${core.url}/#/overview`);
  await expect(reader.getByTestId("read-only")).toHaveText("Nur lesen");
  await expect.poll(() => rowsOf(reader, "active")).toEqual(["dach", "trockner", "hauslast"]);
  const dryer = reader.locator("voltgate-device-row[data-asset=trockner]");
  await expect(dryer.getByTestId("locked")).toBeVisible();
  await expect(dryer.locator("voltgate-mode-buttons")).toHaveCount(0);
  await anon.close();

  // Jonas darf den Trockner schalten; ohne Favoriten oben wie beim Admin die geregelten Verbraucher
  const admin = voltgateApi(page, core.url);
  const jonas = await admin.createUser({ name: "Jonas Keller", login: "jonas" });
  await admin.setGrants(jonas.id, ["trockner"]);
  const user = await userContext(browser, core, "jonas", jonas.password);
  await user.page.goto(`${core.url}/#/overview`);
  const card = user.page.getByTestId("active");
  await expect(card.getByTestId("favorites-hint")).toBeVisible();
  await expect.poll(() => rowsOf(user.page, "active")).toEqual(["trockner", "hauslast"]);
  // Mit dem Stern steht der Trockner als Favorit oben, der Hinweis entfällt
  const starred = await user.page.request.put(
    `${core.url}/api/v1/favorites/trockner`,
    sameOrigin(core, {}),
  );
  expect(starred.status(), await starred.text()).toBe(200);
  await expect(card.getByTestId("favorites-hint")).toHaveCount(0);
  await expect.poll(() => rowsOf(user.page, "active")).toEqual(["trockner", "hauslast"]);
  const granted = user.page.locator("voltgate-device-row[data-asset=trockner]");
  await expect(granted.getByTestId("locked")).toHaveCount(0);
  const heading = isMobile() ? "Hallo Jonas" : "Übersicht";
  await expect(user.page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
  await user.context.close();
});
