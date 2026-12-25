import type { AssetOutlook, OutlookStrategy } from "@voltgate/sdk/schema";
import { loadViewMessages, renderView } from "@voltgate/sdk/testing";
import "@voltgate/ui";
import { afterEach, describe, expect, it } from "vitest";
import "../src/outlook-dialog.js";
import "../src/outlook-timeline.js";

const ADDON = process.cwd().endsWith("addons") ? "view-overview" : "addons/view-overview";
const messages = {
  ...loadViewMessages(ADDON, "view-overview"),
  "strategy-tariff.strategy.name": "Strompreis",
  "strategy-plan.strategy.name": "Ladeplan",
  "strategy-battery.strategy.name": "Netzladen nach Preis",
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
