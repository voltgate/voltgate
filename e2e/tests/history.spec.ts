import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import type { AssetFunction, SessionList } from "@voltgate/sdk/schema";
import { voltgateApi } from "@voltgate/sdk/testing/playwright";
import { expect, test } from "../helpers/fixtures.js";
import { createAsset, login, sameOrigin } from "../helpers/session.js";
import type { StartedCore } from "../helpers/start-core.js";
import { swipe } from "../helpers/touch.js";

/** Sonniger Junitag ab 6 Uhr Ortszeit; Zeitraffer 600: 1 s echte Zeit = 10 min, ein Tag = 144 s */
const START = new Date(2026, 5, 21, 6, 0).toISOString();
test.use({ coreArgs: ["--time-scale", "600", "--start-time", START] });

function apiOf(page: Page, core: StartedCore) {
  const url = (path: string) => `${core.url}${path}`;
  const send = async (method: "put" | "post", path: string, data: object) => {
    const response = await page.request[method](url(path), sameOrigin(core, data));
    expect(response.ok(), await response.text()).toBe(true);
  };
  return {
    put: (path: string, data: object) => send("put", path, data),
    post: (path: string, data: object) => send("post", path, data),
    get: async <T>(path: string) => (await (await page.request.get(url(path))).json()) as T,
  };
}

const sim = (type: string, name: string, config = {}) => ({ type, name, config });

/**
 * Netz, PV 8 kWp, Haus (ohne Raum), Trockner (1000 W, Keller) und Wallbox (Garage); Regelung aktiv,
 * Historie jede Minute
 */
async function plant(page: Page, core: StartedCore) {
  const api = apiOf(page, core);
  await voltgateApi(page, core.url).setHouse({
    floors: { count: 2, basement: true },
    rooms: [
      { name: "Keller", floor: "kg", icon: "box" },
      { name: "Garage", floor: "eg", icon: "car" },
    ],
  });
  const asset = async (
    device: ReturnType<typeof sim>,
    fn: AssetFunction,
    { switchable = false, room = null as string | null } = {},
  ) => (await createAsset(page, core, device, { function: fn, switchable, room })).device;
  await api.put("/api/v1/settings/system", { historyFlushInterval: 60 });
  const ids = {
    grid: await asset(sim("sim-grid", "Netz"), "grid"),
    pv: await asset(sim("sim-pv", "PV", { kwp: 8 }), "producer"),
    house: await asset(sim("sim-house", "Haus"), "consumer"),
    dryer: await asset(sim("sim-switch", "Trockner", { power: 1000 }), "consumer", {
      switchable: true,
      room: "keller",
    }),
    wallbox: await asset(sim("sim-charger", "Wallbox"), "consumer", {
      switchable: true,
      room: "garage",
    }),
  };
  await api.put("/api/v1/consumers/trockner", { settings: { nominalPower: 1000 } });
  await api.put("/api/v1/control/settings", { dryRun: false });
  return { api, ids };
}

const consumersOf = (list: SessionList) => new Set(list.sessions.map((s) => s.consumer));

/** Karte am Zeiger im Tagesdiagramm (schwebend bzw. auf dem Handy fest über der Kurve) */
const readoutOf = (page: Page) => page.getByTestId("day-chart").locator("voltgate-readout");
/** Titel und Werte; ohne Auswahl nicht vorhanden */
const cardOf = (readout: Locator) => readout.locator(".card");
const surfaceOf = (page: Page) => page.getByTestId("day-chart").getByRole("slider");

/** Maus auf einen Anteil der Breite des Elements setzen */
async function pointAt(page: Page, target: Locator, share: number) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  await page.mouse.move(box.x + box.width * share, box.y + box.height / 2);
}

/** Desktop: Werte mit Maus und Pfeiltasten ablesen */
async function readDay(page: Page) {
  const [readout, surface] = [readoutOf(page), surfaceOf(page)];
  await pointAt(page, surface, 0.6);
  await expect(readout).toContainText("Uhr");
  await expect(readout).toContainText("PV");
  await expect(readout).toContainText("Verbrauch");
  await surface.focus();
  const before = await surface.getAttribute("aria-valuetext");
  await page.keyboard.press("ArrowLeft");
  await expect(surface).not.toHaveAttribute("aria-valuetext", before!);
  await expect(surface).toHaveAttribute("aria-valuetext", /^\d\d:\d\d Uhr, PV /);
  await page.keyboard.press("Escape");
  await expect(cardOf(readout)).toHaveCount(0);
}

/** Mit der Maus einen Zeitraum aufziehen (Anteile der Breite) */
async function dragAcross(page: Page, target: Locator, from: number, to: number) {
  await pointAt(page, target, from);
  await page.mouse.down();
  await pointAt(page, target, (from + to) / 2);
  await pointAt(page, target, to);
  await page.mouse.up();
}

/** Ausgeblendete Reihe über das Menü hinter den Pills einblenden; das Menü ist danach wieder zu */
async function showSeries(page: Page, id: string) {
  const menu = page.locator("voltgate-more-menu");
  const more = menu.locator(".more");
  await more.click();
  await expect(menu.locator(".menu")).toBeInViewport({ ratio: 1 });
  await menu.locator(`.entry[data-value="${id}"]`).click();
  await expect(menu.locator(`.entry[data-value="${id}"]`)).toHaveCount(0);
  await more.click();
  await expect(menu.locator(".menu")).toHaveCount(0);
}

/** Desktop: Zeitraum summieren; er übersteht die Pills und fällt mit Esc und beim Blättern weg */
async function sumDay(page: Page, gridChip: Locator) {
  const [readout, surface] = [readoutOf(page), surfaceOf(page)];
  await dragAcross(page, surface, 0.2, 0.6);
  await expect(readout).toContainText("kWh");
  await expect(readout).toContainText("Autarkie");
  await expect(readout).toContainText("Einspeisung");
  await gridChip.click();
  await expect(readout).not.toContainText("Einspeisung");
  await expect(readout).toContainText("Autarkie");
  await showSeries(page, "grid");
  await expect(readout).toContainText("Einspeisung");
  await surface.focus();
  await page.keyboard.press("Escape");
  await expect(cardOf(readout)).toHaveCount(0);
  await dragAcross(page, surface, 0.6, 0.2);
  await expect(readout).toContainText("Autarkie");
  await page.getByTestId("previous").click();
  await expect(page.getByTestId("next")).toBeEnabled();
  await page.getByTestId("next").click();
  await expect(page.getByTestId("next")).toBeDisabled();
  await expect(cardOf(readout)).toHaveCount(0);
}

/** Stelle auf dem Element als Anteil der Breite, auf halber Höhe */
async function spotOn(target: Locator, share: number) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width * share, y: box.y + box.height / 2 };
}

/** Handy: Wischen liest ab, Halten und Ziehen summiert, senkrecht scrollt; die Höhe bleibt gleich */
async function touchDay(page: Page) {
  const [readout, surface] = [readoutOf(page), surfaceOf(page)];
  const height = async () => (await page.getByTestId("day-chart").boundingBox())!.height;
  await expect(readout).toContainText("Wischen zeigt Werte");
  const before = await height();
  await swipe(page, await spotOn(surface, 0.3), await spotOn(surface, 0.6));
  await expect(cardOf(readout)).toContainText("Uhr");
  expect(await height()).toBe(before);
  await swipe(page, await spotOn(surface, 0.3), await spotOn(surface, 0.7), { hold: 600 });
  await expect(cardOf(readout)).toContainText("Autarkie");
  expect(await height()).toBe(before);
  const range = await cardOf(readout).textContent();
  const start = await spotOn(surface, 0.5);
  const scrolled = await page.evaluate(() => window.scrollY);
  await swipe(page, start, { x: start.x, y: start.y - 150 });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolled);
  expect(await cardOf(readout).textContent()).toBe(range);
}

/** Handy: Balken des Monats passen in die Breite, die Karte steht fest darüber */
async function touchMonth(page: Page) {
  await page.getByRole("radio", { name: "Monat" }).click();
  const bars = page.getByTestId("energy-bars");
  // Der 21. Juni ist heute, der Balken liegt bei etwa zwei Dritteln
  const surface = bars.getByRole("slider");
  await swipe(page, await spotOn(surface, 0.4), await spotOn(surface, 0.68));
  await expect(cardOf(bars.locator("voltgate-readout"))).toContainText("Eigenversorgung");
  const layout = await bars.locator(".bar-list").evaluate((list) => {
    const page = document.documentElement;
    list.scrollLeft = page.scrollLeft = 50;
    const [last, right] = [list.lastElementChild!, list.getBoundingClientRect().right];
    const fits = last.getBoundingClientRect().right <= right + 0.5;
    return { fits, scrolled: [list.scrollLeft, page.scrollLeft] };
  });
  expect(layout).toEqual({ fits: true, scrolled: [0, 0] });
}

test("Historie: Kurve, Tagesenergie, Verbrauch nach Raum, Sitzungen, CSV", async ({
  page,
  core,
}, testInfo) => {
  const desktop = testInfo.project.name === "desktop";
  test.setTimeout(200_000);
  await login(page, core);
  const { api, ids } = await plant(page, core);

  // Bis zum Nachmittag laufen Trockner und Wallbox mit Überschuss
  await expect
    .poll(async () => consumersOf(await api.get<SessionList>("/api/v1/history/sessions")), {
      timeout: 120_000,
      intervals: [2_000],
    })
    .toEqual(new Set(["trockner", "wallbox"]));
  // Abstecken beendet die Sitzung der Wallbox
  await api.post(`/api/v1/addons/simulator/routes/charger/${ids.wallbox}`, { connected: false });
  await expect
    .poll(async () => {
      const list = await api.get<SessionList>("/api/v1/history/sessions?consumer=wallbox");
      return list.sessions[0]?.end ?? null;
    })
    .not.toBeNull();
  // Am Abend fehlt der Überschuss: der Trockner schaltet aus, seine Sitzung endet
  await expect
    .poll(
      async () => {
        const list = await api.get<SessionList>("/api/v1/history/sessions?consumer=trockner");
        return list.sessions.every((s) => s.end !== null);
      },
      { timeout: 150_000, intervals: [2_000] },
    )
    .toBe(true);
  // Auch im Zeitraffer hält der Watchdog die Addons nicht für hängend
  expect(core.logs.join("")).not.toMatch(/unresponsive|not ready within/);

  await page.goto(`${core.url}/#/history`);
  await expect(page.getByTestId("day-chart")).toBeVisible();
  // Pills nur für eingeblendete Reihen: PV, Verbrauch und Batterie %; Netz kommt aus dem Menü
  const day = page.locator("view-history-day");
  const chip = (name: string) => day.getByRole("button", { name, exact: true });
  await expect(chip("PV")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("Verbrauch")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("Netz")).toHaveCount(0);
  await showSeries(page, "grid");
  await expect(chip("Netz")).toHaveAttribute("aria-pressed", "true");
  // Der Browser merkt sich die Auswahl über das Neuladen hinweg
  await page.reload();
  await expect(chip("Netz")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("day-chart")).toBeVisible();
  if (desktop) {
    await readDay(page);
    await sumDay(page, chip("Netz"));
  } else await touchDay(page);
  const pv = page.getByTestId("total-pv").locator("dd");
  await expect(pv).toContainText("kWh");
  await expect(page.getByTestId("total-autarky").locator("dd")).toContainText("%");
  // Erlös erst mit eingetragener Vergütung, auch für die schon aufgezeichnete Einspeisung
  await expect(page.getByTestId("total-earnings")).toHaveCount(0);
  await voltgateApi(page, core.url).setHouse({ feedIn: [{ from: null, price: 7.7 }] });
  await page.reload();
  await expect(page.getByTestId("total-earnings").locator("dd")).toHaveText(/^\d+,\d\d\s€$/);

  // Verbrauch nach Raum: beide Räume und „Übrige“ (das Haus steht in keinem Raum)
  const rooms = page.getByTestId("rooms").locator("li");
  await expect(rooms).toHaveCount(3);
  await expect(rooms.filter({ hasText: "Garage" })).toContainText("kWh");
  await expect(rooms.filter({ hasText: "Keller" })).toContainText("kWh");
  await expect(rooms.last()).toContainText("Übrige");
  const table = page.getByTestId("sessions");
  await expect(table).toContainText("Wallbox");
  await expect(table).toContainText("Trockner");

  const download = page.waitForEvent("download");
  await page.getByTestId("sessions-csv").click();
  const file = await (await download).path();
  const csv = readFileSync(file, "utf8");
  expect(csv.split("\r\n")[0]).toMatch(/^consumer,name,start,end,duration_s,energy_kwh/);
  expect(csv).toContain("wallbox,");
  expect(csv).toContain("trockner,");

  // Sitzungsfilter per Chip
  const sessions = page.locator("view-history-sessions");
  await sessions.getByRole("button", { name: "Wallbox", exact: true }).click();
  await expect(table).toContainText("Wallbox");
  await expect(table).not.toContainText("Trockner");

  // CSV des ganzen Tages: Link im Seitenkopf, Minutenwerte aller Reihen
  const dayCsv = page.getByRole("link", { name: "Ganzen Tag als CSV" });
  const href = await dayCsv.getAttribute("href");
  expect(href).toContain("/api/v1/history/series.csv?");
  const response = await page.request.get(`${core.url}${href}`);
  expect(response.headers()["content-type"]).toContain("text/csv");
  expect(response.headers()["content-disposition"]).toMatch(
    /voltgate-series-\d{4}-\d{2}-\d{2}\.csv/,
  );
  const lines = (await response.text()).split("\r\n");
  expect(lines[0]).toMatch(/^time,pv\.power,grid\.power,battery\.power,battery\.soc,home\.power,/);
  expect(lines.length).toBeGreaterThan(10);

  // Heute ist der letzte Tag: kein Weiter, nach Zurück wieder möglich
  await expect(page.getByTestId("next")).toBeDisabled();
  await page.getByTestId("previous").click();
  await expect(page.getByTestId("next")).toBeEnabled();
  await page.getByTestId("next").click();
  await expect(page.getByTestId("next")).toBeDisabled();

  // Ansicht Geräte: eine Reihe je Verbraucher, Verbrauch nach Gerät statt nach Raum
  await page.getByRole("radio", { name: "Geräte" }).click();
  await expect(chip("Wallbox")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("Trockner")).toHaveAttribute("aria-pressed", "true");
  await expect(chip("PV")).toHaveCount(0);
  const devices = page.getByTestId("devices").locator("li");
  await expect(devices.filter({ hasText: "Wallbox" })).toContainText("kWh");
  await expect(devices.filter({ hasText: "Trockner" })).toContainText("kWh");
  await expect(page.getByTestId("rooms")).toHaveCount(0);
  if (desktop) {
    await pointAt(page, surfaceOf(page), 0.6);
    await expect(readoutOf(page)).toContainText("Uhr");
    await expect(readoutOf(page)).not.toContainText("PV");
  }
  await page.getByRole("radio", { name: "Haus" }).click();
  await expect(chip("PV")).toHaveAttribute("aria-pressed", "true");

  // Woche: Balken statt Diagramm, kein CSV des Tages
  await page.getByRole("radio", { name: "Woche" }).click();
  await expect(page.getByTestId("energy-bars")).toBeVisible();
  await expect(dayCsv).toHaveCount(0);
  await expect(page.getByTestId("day-chart")).toHaveCount(0);
  // Der Balken von heute (Sonntag) ist der letzte
  if (desktop) {
    const bars = page.getByTestId("energy-bars");
    await pointAt(page, bars.getByRole("slider"), 0.95);
    await expect(bars.locator("voltgate-readout")).toContainText("Eigenversorgung");
    await expect(bars.locator("voltgate-readout")).toContainText("Autarkie");
    await expect(bars.locator("voltgate-readout")).toContainText("Erlös");
  } else await touchMonth(page);
});

/** Zeichnet das Canvas die Gitterlinien in der Farbe, die der Token gerade hat? */
const gridFollowsTheme = (page: Page) =>
  page.getByTestId("day-chart").evaluate((chart) => {
    const canvas = chart.shadowRoot!.querySelector("canvas")!;
    const hex = getComputedStyle(chart).getPropertyValue("--voltgate-color-divider").trim();
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.length; i += 4)
      if (data[i] === r && data[i + 1] === g && data[i + 2] === b && data[i + 3] === 255)
        return true;
    return false;
  });

test("Hell/Dunkel bei offener Seite: das Diagramm wechselt mit", async ({ page, core }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await login(page, core);
  await apiOf(page, core).put("/api/v1/settings/system", { historyFlushInterval: 60 });
  await createAsset(page, core, sim("sim-grid", "Netz"), { function: "grid" });
  await createAsset(page, core, sim("sim-pv", "PV", { kwp: 8 }), { function: "producer" });
  await page.goto(`${core.url}/#/history`);
  await expect(async () => {
    await page.reload();
    await expect(page.getByTestId("day-chart")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect.poll(() => gridFollowsTheme(page)).toBe(true);
  // Das System wechselt
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => gridFollowsTheme(page)).toBe(true);
  // Der Knopf in der App wechselt
  await page.getByRole("button", { name: "Hell oder dunkel" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect.poll(() => gridFollowsTheme(page)).toBe(true);
});
