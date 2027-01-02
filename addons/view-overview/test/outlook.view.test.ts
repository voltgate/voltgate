import type { AssetOutlook, OutlookStrategy } from "@voltgate/sdk/schema";
import { loadViewMessages, renderView } from "@voltgate/sdk/testing";
import "@voltgate/ui";
import { afterEach, describe, expect, it } from "vitest";
import "../src/outlook-dialog.js";
import "../src/outlook-timeline.js";
import {
  curve,
  forecast,
  FOREIGN,
  mode,
  outlookOf as storageOutlook,
  price,
  STORAGE,
} from "./outlook-fixtures.js";

const ADDON = process.cwd().endsWith("addons") ? "view-overview" : "addons/view-overview";
const messages = {
  ...loadViewMessages(ADDON, "view-overview"),
  ...FOREIGN,
  "strategy-tariff.strategy.name": "Strompreis",
  "strategy-plan.strategy.name": "Ladeplan",
  "strategy-tariff.outlook.limit": "Unter {limit} ct/kWh",
};
const H = 3_600_000;
/** 22.12.2026, 18:00 in Berlin */
const NOW = Date.UTC(2026, 11, 22, 17);
const ASSET = { id: "trockner", name: "Trockner", function: "consumer", icon: null, room: null };

const strategy = (key: string, extra: Partial<OutlookStrategy> = {}): OutlookStrategy => {
  const [addon = "", id = ""] = key.split("/");
  return {
    ...{ key, addon, id, name: `${addon}.strategy.name` },
    ...{ state: "ok", slots: [], note: null },
    ...extra,
  };
};

const TARIFF = strategy("strategy-tariff/tariff", {
  slots: [{ start: NOW + 5.25 * H, end: NOW + 6 * H, kind: "force-on" }],
  note: { key: "strategy-tariff.outlook.limit", params: { limit: 12 } },
});
const PLAN = strategy("strategy-plan/plan", {
  slots: [
    { start: NOW + 6 * H, end: NOW + 12 * H, kind: "min-power", value: 1400 },
    { start: NOW + 23 * H, end: NOW + 24 * H, kind: "min-power", value: 1400 },
  ],
});

function outlookOf(strategies: OutlookStrategy[]): AssetOutlook {
  return {
    ...{ asset: "trockner", function: "consumer", from: NOW, to: NOW + 24 * H },
    ...{ switching: "allowed", mode: "smart", manual: null, reason: null },
    ...{ threshold: null, battery: null, strategies },
  };
}

async function render(strategies: OutlookStrategy[]) {
  const api = { "/api/v1/assets/trockner/outlook": outlookOf(strategies) };
  const view = await renderView("view-overview-outlook", { asset: ASSET }, { api, messages });
  await view.waitFor(() => view.query('[data-testid="outlook-strategy"]'));
  await view.update();
  return view;
}

/** Abschnitte der Strategien mit Name, Zeile und Zeitleiste */
function sections(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>('[data-testid="outlook-strategy"]')].map(
    (section) => ({
      name: section.querySelector("h3")?.textContent?.trim(),
      line: section.querySelector("p")?.textContent?.trim() ?? null,
      timeline: section.querySelector<HTMLElement>("view-overview-outlook-timeline"),
    }),
  );
}

/** Balken einer Zeitleiste als [Klasse, x, Breite] in Einheiten der viewBox (0–1000) */
async function bars(timeline: HTMLElement | null) {
  await (timeline as { updateComplete?: Promise<unknown> } | null)?.updateComplete;
  return [...(timeline?.shadowRoot?.querySelectorAll("rect[data-slot]") ?? [])].map((rect) => [
    rect.getAttribute("class"),
    Number(rect.getAttribute("x")),
    Number(rect.getAttribute("width")),
  ]);
}

afterEach(() => document.body.replaceChildren());

describe("Popup: Zeitleisten der Strategien", () => {
  it("zwei Strategien: Zeitleisten mit Lage der Balken, Name für Screenreader, nächster Lauf", async () => {
    const view = await render([TARIFF, PLAN]);
    expect(view.text("outlook-next")).toBe("Nächster Lauf: heute 23:15 · Strompreis");
    const [tariff, plan] = sections(view.root);
    expect(tariff).toMatchObject({ name: "Strompreis", line: "Unter 12 ct/kWh" });
    expect(await bars(tariff?.timeline ?? null)).toEqual([["force-on", 218.8, 31.2]]);
    expect(plan?.line).toBeNull();
    expect(await bars(plan?.timeline ?? null)).toEqual([
      ["min-power", 250, 250],
      ["min-power", 958.3, 41.7],
    ]);
    const svg = plan?.timeline?.shadowRoot?.querySelector("svg");
    expect(svg?.getAttribute("role")).toBe("img");
    expect(svg?.getAttribute("aria-label")).toBe(
      "Ladeplan: Mindestleistung 00:00–06:00, Mindestleistung 17:00–18:00",
    );
    const axis = plan?.timeline?.shadowRoot?.querySelectorAll(".axis span") ?? [];
    expect([...axis].map((mark) => mark.textContent)).toEqual(["jetzt", "00:00", "06:00", "12:00"]);
  });

  it("Zustände none und failed: Hinweis statt Zeitleiste, kein nächster Lauf", async () => {
    const none = strategy("strategy-plan/plan", { state: "none" });
    const failed = strategy("strategy-battery/battery", { state: "failed" });
    const view = await render([none, failed]);
    expect(sections(view.root).map(({ name, line, timeline }) => [name, line, timeline])).toEqual([
      ["Ladeplan", "Kein Zeitplan", null],
      ["Netzladen nach Preis", "Ausblick gerade nicht verfügbar", null],
    ]);
    expect(view.query('[data-testid="outlook-next"]')).toBeNull();
  });
});

describe("Popup: PV-Überschuss ohne bekannte Leistung", () => {
  const running = (power: number) => ({ on: true, power, quality: "good" });

  it("folgt den Live-Werten: unter 10 W Nennleistung eintragen, sonst lernen", async () => {
    const threshold = { watts: null, need: null, sunShare: 100, basis: null };
    const api = { "/api/v1/assets/trockner/outlook": { ...outlookOf([]), threshold } };
    const props = { asset: ASSET, consumer: running(7) };
    const view = await renderView("view-overview-outlook", props, { api, messages });
    await view.waitFor(() => view.query('[data-testid="outlook-threshold"]'));
    expect(view.text("outlook-threshold")).toContain("Trag die Nennleistung ein");
    Object.assign(view.el, { consumer: running(0) });
    await view.update();
    expect(view.text("outlook-threshold")).toContain("lernt voltgate beim ersten Lauf");
  });
});

describe("Popup: Kopf", () => {
  const SPEICHER = { ...ASSET, id: "speicher", name: "Speicher", function: "storage" };
  const live = (power: number) => ({
    ...{ id: "speicher", type: "storage", name: "Speicher", parent: "grid" },
    ...{ power, soc: 85, quality: "good" },
  });

  it("Live-Werte aktualisieren Unterzeile und Pille ohne neuen Aufruf", async () => {
    const outlook = storageOutlook();
    const view = await renderView(
      "view-overview-outlook",
      { asset: SPEICHER, node: live(317), icon: "battery", room: "Keller" },
      { api: { "/api/v1/assets/speicher/outlook": outlook }, messages },
    );
    await view.waitFor(() => view.text("outlook-status"));
    expect(view.text("outlook-sub")).toBe("Keller · entlädt mit 317 W");
    expect(view.text("outlook-status")).toBe("Eigenverbrauch");
    expect(view.query("voltgate-dialog")?.hasAttribute("full")).toBe(false);

    Object.assign(view.el, { node: live(-2000) });
    await view.update();
    expect(view.text("outlook-sub")).toBe("Keller · lädt mit 2,0 kW");
    Object.assign(view.el, { node: { ...live(-2000), quality: "stale" } });
    await view.update();
    expect(view.text("outlook-sub")).toBe("Keller");
    expect(view.text("outlook-status")).toBe("Veraltet");
    view.ctx.publish("control", { ts: NOW, pause: { key: "core.reason.gridStale" } });
    Object.assign(view.el, { node: live(0) });
    await view.update();
    expect(view.text("outlook-status")).toBe("Pausiert");
    expect(view.ctx.calls).toHaveLength(1);
  });
});

const AKKU = { ...ASSET, id: "speicher", name: "Speicher", function: "storage" };
const akku = (power: number | null, extra: object = {}) => ({
  ...{ id: "speicher", type: "storage", name: "Speicher", parent: "grid" },
  ...{ power, soc: 85, quality: "good" },
  ...extra,
});

/** Popup des Speichers mit diesem Ausblick; `deep` sucht auch in den Elementen darin */
async function renderStorage(outlook: AssetOutlook, options: object = {}) {
  const current = { outlook };
  const api = () => current.outlook;
  const props = { asset: AKKU, node: akku(317), icon: "battery", room: "Keller" };
  const view = await renderView("view-overview-outlook", props, { api, messages, ...options });
  const find = (root: ParentNode, selector: string): HTMLElement | null => {
    const hit = root.querySelector<HTMLElement>(selector);
    if (hit) return hit;
    for (const el of root.querySelectorAll("*")) {
      const inner = el.shadowRoot && find(el.shadowRoot, selector);
      if (inner) return inner;
    }
    return null;
  };
  const deep = (selector: string) => find(view.root, selector);
  const text = (id: string) =>
    deep(`[data-testid="${id}"]`)?.textContent?.replace(/\s+/g, " ").trim() ?? null;
  await view.waitFor(() => view.text("outlook-status"));
  const waitFor = (check: () => unknown) => view.waitFor(check);
  const update = () => view.update();
  return { el: view.el, ctx: view.ctx, waitFor, update, deep, text, current };
}

describe("Popup: geplanter Ladestand des Speichers", () => {
  const press = async (surface: HTMLElement | null, key: string) => {
    const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
    surface?.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 0));
    return event;
  };

  it("Grundfall: Überschrift, Kurve, Legende, Werte, Strategie und Link", async () => {
    const { text, deep } = await renderStorage(storageOutlook());
    expect(text("outlook-headline")).toBe(
      "Versorgt das Haus bis 03:00 und lädt dann auf 43 % nach",
    );
    expect(text("outlook-sub")).toBe("Keller · entlädt mit 317 W");
    expect(text("outlook-legend")).toBe("NetzladenSonne");
    expect(deep('[data-testid="outlook-plan"]')?.querySelectorAll(".column")).toHaveLength(3);
    expect(deep("polyline")?.getAttribute("points")).toMatch(/^0,15 /);
    const values = [...(deep('[data-testid="outlook-values"]')?.children ?? [])];
    expect(values.map((each) => each.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      ...["Netzladen 2,2 kWh", "Lädt bis 43 %", "Bedarf 12,4 kWh", "PV 5,2 kWh"],
    ]);
    expect(text("outlook-source")).toBe("Netzladen nach Prognose");
    expect(text("outlook-link")).toBe("Einstellungen ändern →");
    for (const old of ["outlook-reason", "outlook-next", "outlook-strategy"])
      expect(deep(`[data-testid="${old}"]`)).toBeNull();
  });

  it("ohne Anmeldung „Zum Gerät“", async () => {
    const session = { loggedIn: false, scope: "read", user: null };
    const { text } = await renderStorage(storageOutlook(), { session });
    expect(text("outlook-link")).toBe("Zum Gerät →");
  });

  it("Ablesen per Tastatur; Esc hebt erst die Auswahl auf, dann nicht mehr", async () => {
    const { deep } = await renderStorage(storageOutlook());
    const surface = deep(".surface");
    expect(surface?.getAttribute("aria-valuetext")).toBe("–");
    expect(surface?.getAttribute("aria-label")).toMatch(/^Geplanter Ladestand: jetzt 85 %/);
    await press(surface, "ArrowRight");
    expect(surface?.getAttribute("aria-valuetext")).toBe(
      "18:00–18:15, Ladestand 85 → 83 %, Strompreis 17,0 ct",
    );
    expect((await press(surface, "Escape")).defaultPrevented).toBe(true);
    expect(surface?.getAttribute("aria-valuetext")).toBe("–");
    expect((await press(surface, "Escape")).defaultPrevented).toBe(false);
  });

  it("nach einem Viertelstundenwechsel bleibt die Auswahl an ihrer Uhrzeit, bis sie vergangen ist", async () => {
    const { deep, el, current, waitFor } = await renderStorage(storageOutlook());
    const surface = deep(".surface");
    for (let i = 0; i < 3; i++) await press(surface, "ArrowRight");
    expect(surface?.getAttribute("aria-valuetext")).toMatch(/^18:30–18:45/);
    /** Ausblick einige Viertelstunden später */
    const reload = async (quarters: number) => {
      const from = NOW + (quarters * H) / 4;
      const soc = [{ ts: from, value: 80 }, ...STORAGE.soc.slice(1)];
      current.outlook = storageOutlook([forecast({ ...STORAGE, soc })], {
        from,
        to: from + 24 * H,
      });
      await (el as unknown as { load: () => Promise<void> }).load();
      await waitFor(() => surface?.getAttribute("aria-valuenow") === String(2 - quarters));
    };
    await reload(1);
    expect(surface?.getAttribute("aria-valuetext")).toMatch(/^18:30–18:45/);
    current.outlook = storageOutlook();
    const from = NOW + H;
    const soc = [{ ts: from, value: 80 }, ...STORAGE.soc.slice(1)];
    current.outlook = storageOutlook([forecast({ ...STORAGE, soc })], { from, to: from + 24 * H });
    await (el as unknown as { load: () => Promise<void> }).load();
    await waitFor(() => surface?.getAttribute("aria-valuetext") === "–");
  });

  it("aufgezogener Zeitraum: Rest bleibt, wenn der Anfang vergangen ist", async () => {
    const { deep, el, current, waitFor } = await renderStorage(storageOutlook());
    const surface = deep(".surface");
    await press(surface, "ArrowRight");
    for (let i = 0; i < 4; i++) {
      const init = { key: "ArrowRight", shiftKey: true, bubbles: true };
      surface?.dispatchEvent(new KeyboardEvent("keydown", init));
    }
    await waitFor(() => surface?.getAttribute("aria-valuetext")?.startsWith("18:00–19:15"));
    const from = NOW + H / 2;
    const soc = [{ ts: from, value: 80 }, ...curve([9, 20], [24, 24])];
    current.outlook = storageOutlook([forecast({ ...STORAGE, soc })], { from, to: from + 24 * H });
    await (el as unknown as { load: () => Promise<void> }).load();
    await waitFor(() => surface?.getAttribute("aria-valuetext")?.startsWith("18:30–19:15"));
  });

  it("lädt der Plan gerade, steht der Ladestand im Kopf", async () => {
    const reason = { key: "core.reason.normal" };
    const now = [forecast(STORAGE, [mode(0, 1, "charge"), mode(11, 12, "charge")])];
    const charging = storageOutlook(now, { battery: { mode: "charge", reason } });
    const { text, el, update } = await renderStorage(charging);
    Object.assign(el, { node: akku(-4000, { soc: 34 }) });
    await update();
    expect(text("outlook-sub")).toBe("Keller · 34 %, lädt mit 4,0 kW");
    expect(text("outlook-headline")).toBe("Lädt gerade aus dem Netz, bis 06:00 auf 43 %");
  });
});

describe("Popup: Sonderfälle des Speichers", () => {
  const normal = { mode: "normal" as const, reason: { key: "core.reason.normal" } };
  const waiting = (): OutlookStrategy => ({
    ...forecast(null, []),
    note: { key: "forecast.note" },
  });

  it("5: hält wegen eines Verbrauchers: Grund als Überschrift, Hinweis über der Kurve", async () => {
    const reason = { key: "core.reason.batteryHoldWhile", params: { consumer: "Wallbox" } };
    const { text } = await renderStorage(
      storageOutlook(undefined, { battery: { mode: "hold", reason } }),
    );
    expect(text("outlook-headline")).toBe("Speicher halten: Wallbox läuft");
    expect(text("outlook-note")).toMatch(/^Die Kurve zeigt den Plan ohne das Halten/);
    expect(text("outlook-status")).toBe("Halten");
  });

  it("7: Plan endet früher: Rest beschriftet, Ablesen bis zum letzten Punkt", async () => {
    const soc = curve([0, 85], [6, 34]);
    const short = { ...STORAGE, soc, gridWh: 0, targetSoc: null, nextChargeAt: null };
    const prices = { slots: [{ start: NOW, end: NOW + 6 * H, value: 20 }] };
    const { text, deep } = await renderStorage(
      storageOutlook([forecast(short, [])], { prices, battery: normal }),
    );
    expect(text("outlook-rest")).toBe("Preise noch nicht bekannt");
    expect(deep('[data-value="demand"]')?.textContent).toContain("Bedarf bis 0 Uhr");
    expect(deep(".surface")?.getAttribute("aria-valuemax")).toBe("23");
  });

  it("8: Strategie davor: Hinweis und Zahl der Strategien", async () => {
    const { text } = await renderStorage(storageOutlook([price(), forecast()]));
    expect(text("outlook-note")).toMatch(/^„Netzladen nach Preis“ geht vor/);
    expect(text("outlook-source")).toBe("2 Strategien aktiv");
  });

  it("9 und 10: kein Plan: Grund, Ladestand und Satz, nur der Raum im Kopf", async () => {
    const { text, deep } = await renderStorage(storageOutlook([waiting()]));
    expect(text("outlook-headline")).toBe("Netzladen lohnt sich nicht");
    expect(text("outlook-level")).toBe("85 % entlädt mit 317 W");
    expect(text("outlook-self")).toBe("Solange kein Plan da ist, regelt die Batterie selbst.");
    expect(text("outlook-sub")).toBe("Keller");
    expect(deep('[role="img"]')?.getAttribute("aria-label")).toBe("Ladestand 85 %");
    expect(deep("view-overview-outlook-plan")).toBeNull();
  });

  it("Strategie mit Zeiten, aber ohne Kurve: Ladestand und Zeitleiste", async () => {
    const { text, deep } = await renderStorage(storageOutlook([price()]));
    expect(text("outlook-headline")).toBe(
      "Nächstes Netzladen: morgen 02:00 · Netzladen nach Preis",
    );
    expect(text("outlook-level")).toContain("85 %");
    expect(text("outlook-strategy")).toContain("Netzladen unter 18 ct/kWh bis 60 %");
    expect(deep("view-overview-outlook-timeline")).not.toBeNull();
    expect(deep('[data-testid="outlook-self"]')).toBeNull();
  });

  it("11: keine Strategie", async () => {
    const { text } = await renderStorage(storageOutlook([], { battery: null }));
    expect(text("outlook-headline")).toBe("Die Batterie regelt selbst");
    expect(text("outlook-self")).toMatch(/Eine Strategie zum Netzladen ist nicht aktiv\.$/);
    expect(text("outlook-source")).toBe("");
  });

  it("12: nur messen: Ladestand und Hinweis mit Schloss, ohne Überschrift", async () => {
    const locked = storageOutlook([], { switching: "unsupported", battery: null });
    const { text, deep } = await renderStorage(locked);
    expect(text("outlook-status")).toBe("Nur messen");
    expect(text("outlook-level")).toContain("85 %");
    expect(deep('[data-testid="outlook-locked"]')?.getAttribute("heading")).toBe(
      "Dieses Gerät misst nur, voltgate kann es nicht schalten.",
    );
    for (const id of ["outlook-headline", "outlook-self"])
      expect(deep(`[data-testid="${id}"]`)).toBeNull();
  });

  it("13: Platzhalter beim ersten Laden, für Verbraucher kürzer", async () => {
    const blocks = async (asset: object) => {
      const api = () => new Promise(() => undefined);
      const view = await renderView("view-overview-outlook", { asset }, { api, messages });
      const placeholder = await view.waitFor(() => view.query('[data-testid="outlook-loading"]'));
      expect(placeholder.getAttribute("role")).toBe("status");
      expect(placeholder.getAttribute("aria-label")).toBe("Lädt …");
      return placeholder.children.length;
    };
    expect(await blocks(AKKU)).toBe(3);
    expect(await blocks(ASSET)).toBe(2);
  });

  it("14: Fehler nach erfolgreichem Laden: letzter Stand gedämpft, danach erholt", async () => {
    const current: { answer: AssetOutlook | null } = { answer: storageOutlook() };
    const api = () => {
      if (!current.answer) throw new Error("Verbindung unterbrochen");
      return current.answer;
    };
    const props = { asset: AKKU, node: akku(317), icon: "battery", room: "" };
    const view = await renderView("view-overview-outlook", props, { api, messages });
    await view.waitFor(() => view.text("outlook-status"));
    const content = () => view.query('[data-testid="outlook-content"]');
    expect(content()?.hasAttribute("inert")).toBe(false);

    const reload = (minutes: number) =>
      view.ctx.publish("control", { ts: NOW + minutes * 60_000, pause: null });
    reload(0);
    await view.update();
    current.answer = null;
    reload(1);
    const error = await view.waitFor(() => view.text("outlook-error"));
    expect(error).toContain("Der Ausblick lässt sich gerade nicht laden");
    expect(error).toContain("Stand von 18:00. Der nächste Versuch folgt in einer Minute.");
    expect(content()?.hasAttribute("inert")).toBe(true);
    expect(content()?.className).toBe("old");

    current.answer = storageOutlook();
    reload(2);
    await view.waitFor(() => view.query('[data-testid="outlook-error"]') === null);
    expect(content()?.hasAttribute("inert")).toBe(false);
  });

  it("14: Fehler beim ersten Laden: nur die Meldung", async () => {
    const api = () => {
      throw new Error("Verbindung unterbrochen");
    };
    const view = await renderView("view-overview-outlook", { asset: AKKU }, { api, messages });
    const error = await view.waitFor(() => view.text("outlook-error"));
    expect(error).not.toContain("Stand von");
    expect(view.query('[data-testid="outlook-loading"]')).toBeNull();
    expect(view.query('[data-testid="outlook-content"]')).toBeNull();
  });

  it("15: veralteter Ladestand mit Zeit aus den Datenpunkten", async () => {
    const { text, el, ctx, update, waitFor } = await renderStorage(storageOutlook([waiting()]));
    const asset = { ...AKKU, device: "akku" };
    Object.assign(el, { node: akku(317, { quality: "stale" }), asset });
    await waitFor(() => text("outlook-status") === "Veraltet");
    expect(text("outlook-level")).toBe("85 % veraltet");
    const entry = { device: "akku", capability: "battery@1", key: "soc", value: 85 };
    const datapoints = [{ ...entry, ts: NOW - H, quality: "stale" }];
    ctx.publish("datapoints", { datapoints });
    await update();
    await waitFor(() => text("outlook-level") === "85 % zuletzt um 17:00");
  });
});
