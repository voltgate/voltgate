// Popup der Hausbatterie in „Favoriten & Aktiv“ mit dem geplanten Ladestand: Simulator-Anlage, die
// Antwort des Ausblicks durch feste Daten ersetzt. Prüft Überlauf und Überdeckung der Beschriftungen,
// Ablesen mit Maus bzw. Finger und Esc; Bildschirmfotos hell und dunkel hängen am Bericht
import type { Locator, Page, TestInfo } from "@playwright/test";
import type { AssetOutlook } from "@voltgate/sdk/schema";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, isMobile, login } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";
import { forecast, price, shortOutlook, storageOutlook } from "../helpers/storage-outlook.js";
import { swipe } from "../helpers/touch.js";

const START = new Date(2026, 5, 21, 11, 0).toISOString();
/** 10 s echte Zeit = 1 min der Anlage */
test.use({ coreArgs: ["--time-scale", "6", "--start-time", START] });

/** Anlage mit Speicher als Favorit; öffnet sein Popup mit diesem Ausblick */
async function openStorage(page: Page, core: StartedCore, outlook: AssetOutlook) {
  await login(page, core, "/login");
  const sim = (type: string, name: string) => ({ type, name, config: {} });
  await createAsset(page, core, sim("sim-grid", "Netzzähler"), { function: "grid", name: "Netz" });
  await createAsset(page, core, sim("sim-battery", "Speicher"), {
    ...{ function: "storage", switchable: true },
  });
  const api = voltgateApi(page, core.url);
  await api.put("/api/v1/settings/system", { timezone: "Europe/Berlin" });
  // Mitgeliefert, aber inaktiv: erst aktiv kennt die Shell den Namen der Strategie
  await api.put("/api/v1/addons/strategy-battery/enabled", { enabled: true, confirm: true });
  await api.put("/api/v1/favorites/speicher", {});
  await page.route("**/api/v1/assets/speicher/outlook", (route) =>
    route.fulfill({ json: outlook }),
  );
  await page.goto(`${core.url}/#/overview`);
  await page.reload();
  const row = page.locator("voltgate-device-row[data-asset=speicher]");
  await row.getByRole("button", { name: "Speicher: Verhalten im Modus Smart" }).click();
  const dialog = page.getByRole("dialog", { name: "Speicher" });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Kein waagrechtes Scrollen im Dialog */
async function expectNoOverflow(dialog: Locator) {
  const over = await dialog.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

/** Beschriftungen liegen in der Grafik und überdecken einander nicht */
async function expectClearLabels(dialog: Locator) {
  const problems = await dialog.getByTestId("outlook-plan").evaluate((chart) => {
    const outer = chart.getBoundingClientRect();
    const labels = [...chart.querySelectorAll("[data-label], [data-mark]")].map((el) => ({
      text: el.textContent?.trim() ?? "",
      rect: el.getBoundingClientRect(),
    }));
    const outside = labels.filter(
      ({ rect }) =>
        rect.left < outer.left - 1 ||
        rect.right > outer.right + 1 ||
        rect.top < outer.top - 1 ||
        rect.bottom > outer.bottom + 1,
    );
    const covered = labels.flatMap((a, i) =>
      labels
        .slice(i + 1)
        .filter(
          (b) =>
            a.rect.left < b.rect.right &&
            b.rect.left < a.rect.right &&
            a.rect.top < b.rect.bottom &&
            b.rect.top < a.rect.bottom,
        )
        .map((b) => `${a.text} / ${b.text}`),
    );
    return { count: labels.length, outside: outside.map(({ text }) => text), covered };
  });
  expect(problems.count).toBeGreaterThan(3);
  expect(problems).toMatchObject({ outside: [], covered: [] });
}

/** Bildschirmfotos hell und dunkel für den Vergleich mit dem Entwurf */
async function attachShots(page: Page, testInfo: TestInfo, name: string) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const path = testInfo.outputPath(`${name}-${colorScheme}.png`);
    await page.screenshot({ path, animations: "disabled" });
    await testInfo.attach(`${name}-${colorScheme}`, { path, contentType: "image/png" });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("Grundfall: Überschrift, Kurve, Werte und Ablesen", async ({ page, core }, testInfo) => {
  const dialog = await openStorage(page, core, storageOutlook());
  await expect(dialog.getByTestId("outlook-headline")).toHaveText(
    "Versorgt das Haus bis 03:00 und lädt dann auf 43 % nach",
  );
  await expect(dialog.getByTestId("outlook-values")).toContainText("2,2 kWh");
  await expect(dialog.getByTestId("outlook-source")).toHaveText("Netzladen nach Prognose");
  await expectNoOverflow(dialog);
  await expectClearLabels(dialog);
  await attachShots(page, testInfo, "grundfall");

  const surface = dialog.getByRole("slider");
  const box = (await surface.boundingBox())!;
  // 03:05 liegt 9,5 Stunden nach 17:35
  const spot = { x: box.x + (box.width * 9.5) / 24, y: box.y + box.height / 2 };
  if (isMobile()) await swipe(page, { x: spot.x - 60, y: spot.y }, spot);
  else await page.mouse.move(spot.x, spot.y);
  await expect(surface).toHaveAttribute(
    "aria-valuetext",
    "03:00–03:15, Ladestand 24 → 33 %, Netzladen bis 4,0 kW, Strompreis 17,0 ct",
  );
  await expectNoOverflow(dialog);
  await attachShots(page, testInfo, "ablesen");

  await surface.focus();
  await page.keyboard.press("ArrowRight");
  await expect(surface).toHaveAttribute("aria-valuetext", /^03:15–03:30/);
  await page.keyboard.press("Escape");
  await expect(surface).toHaveAttribute("aria-valuetext", "–");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("Plan endet früher: Rest schraffiert und beschriftet", async ({ page, core }, testInfo) => {
  const dialog = await openStorage(page, core, shortOutlook());
  await expect(dialog.getByTestId("outlook-headline")).toHaveText(
    "Kein Netzladen: lohnt sich vor den nächsten teuren Stunden nicht",
  );
  await expect(dialog.getByTestId("outlook-rest")).toHaveText("Preise noch nicht bekannt");
  await expect(dialog.getByTestId("outlook-values")).toContainText("Bedarf bis 0 Uhr");
  await expectNoOverflow(dialog);
  await expectClearLabels(dialog);
  await attachShots(page, testInfo, "plan-endet-frueher");
  // Ablesen endet am letzten Punkt
  const surface = dialog.getByRole("slider");
  await surface.focus();
  await page.keyboard.press("End");
  await expect(surface).toHaveAttribute("aria-valuetext", /^23:45–00:00, Ladestand/);
});

test("Strategie ohne Kurve geht vor: Hinweis und Zahl der Strategien", async ({
  page,
  core,
}, testInfo) => {
  const dialog = await openStorage(page, core, storageOutlook([price(), forecast()]));
  await expect(dialog.getByTestId("outlook-note")).toContainText(
    "„Netzladen nach Preis“ geht vor (Netzladen unter 18 ct/kWh bis 60 %).",
  );
  await expect(dialog.getByTestId("outlook-source")).toHaveText("2 Strategien aktiv");
  await expectNoOverflow(dialog);
  await expectClearLabels(dialog);
  await attachShots(page, testInfo, "strategie-davor");
});

test("ohne Kurve: Ladestand und Grund bzw. Zeitleiste", async ({ page, core }, testInfo) => {
  const note = { key: "strategy-battery.forecast.outlook.tooLittle", params: { days: 2, min: 3 } };
  const dialog = await openStorage(page, core, storageOutlook([{ ...forecast(null, []), note }]));
  await expect(dialog.getByTestId("outlook-headline")).toHaveText(
    "Noch zu wenig Verlauf (2 von 3 Tagen)",
  );
  await expect(dialog.getByTestId("outlook-level")).toContainText("50 %");
  await expect(dialog.getByTestId("outlook-self")).toBeVisible();
  await expectNoOverflow(dialog);
  await attachShots(page, testInfo, "ohne-kurve");

  await page.keyboard.press("Escape");
  await page.route("**/api/v1/assets/speicher/outlook", (route) =>
    route.fulfill({ json: storageOutlook([price()]) }),
  );
  const row = page.locator("voltgate-device-row[data-asset=speicher]");
  await row.getByRole("button", { name: "Speicher: Verhalten im Modus Smart" }).click();
  await expect(dialog.getByTestId("outlook-strategy")).toContainText("Netzladen nach Preis");
  await expectNoOverflow(dialog);
  await attachShots(page, testInfo, "ohne-kurve-zeitleiste");
});

test("Fehler: der letzte Stand bleibt gedämpft stehen", async ({ page, core }, testInfo) => {
  const dialog = await openStorage(page, core, storageOutlook());
  await expect(dialog.getByTestId("outlook-plan")).toBeVisible();
  await page.route("**/api/v1/assets/speicher/outlook", (route) => route.abort());
  // Das Popup lädt neu, sobald die Anlage eine Minute weiter ist
  await expect(dialog.getByTestId("outlook-error")).toContainText("Stand von 17:35.", {
    timeout: 20_000,
  });
  await expect(dialog.getByTestId("outlook-plan")).toBeVisible();
  await expectNoOverflow(dialog);
  await attachShots(page, testInfo, "fehler");
});
