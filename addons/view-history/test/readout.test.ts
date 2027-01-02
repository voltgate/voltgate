import type { EnergyBucket, EnergyReport, HistorySeries } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import de from "../i18n/de.json";
import en from "../i18n/en.json";
import { seriesDefs, type Scope } from "../src/model.js";
import {
  bucketReadout,
  bucketRowCount,
  pointReadout,
  rangeReadout,
  readoutRows,
  type DayInput,
  type TextEnv,
} from "../src/readout.js";
import { daySamples } from "../src/samples.js";

const MINUTE = 60_000;
/** 1. Juni 2026, 11:10 Uhr in Berlin */
const START = Date.UTC(2026, 5, 1, 9, 10);

/** Texte aus den echten Sprachdateien */
function env(locale: "de" | "en"): TextEnv {
  const texts: Record<string, unknown> = locale === "de" ? de : en;
  const t = (key: string, params: Record<string, string | number> = {}) => {
    const path = key.replace("view-history.", "").split(".");
    const text = path.reduce<unknown>(
      (node, part) => (node as Record<string, unknown>)[part],
      texts,
    );
    if (typeof text !== "string") throw new Error(`Text fehlt: ${key}`);
    return text.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name]));
  };
  return { t, locale, timezone: "Europe/Berlin" };
}

/** Minutenwerte je Schlüssel ab `START`; `null` = Messwert fehlt */
function samplesOf(values: Record<string, (number | null)[]>) {
  const series = Object.entries(values).map(([key, list]) => ({
    key,
    points: list.flatMap((avg, i) =>
      avg === null ? [] : [{ ts: START + i * MINUTE, avg, min: avg, max: avg, energy: null }],
    ),
  }));
  return daySamples({ resolution: "1m", series } satisfies HistorySeries);
}

function inputOf(
  scope: Scope,
  values: Record<string, (number | null)[]>,
  visible?: string[],
): DayInput {
  const consumers = Object.keys(values).flatMap((key) => {
    const id = /^consumer:(.+)\.power$/.exec(key)?.[1];
    return id ? [{ id, name: id.toUpperCase() }] : [];
  });
  const defs = seriesDefs(env("de").t, consumers, scope);
  return {
    ...{ samples: samplesOf(values), scope },
    defs: visible ? defs.filter((def) => visible.includes(def.id)) : defs,
  };
}

const plain = (text: string) => text.replace(/\s/gu, " ");
const rowsOf = (readout: { rows: { label: string; value: string }[] }) =>
  readout.rows.map((row) => [row.label, plain(row.value)]);

/** `count`-mal derselbe Wert */
const times = (count: number, value: number | null) => Array<number | null>(count).fill(value);

const HOUSE = {
  "pv.power": [3900],
  "grid.power": [-1200],
  "battery.power": [-2407],
  "battery.soc": [49.2],
};

/** Ein Wert je Gerät: a = 100 W, b = 200 W … */
const devices = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      `consumer:${String.fromCharCode(97 + i)}.power`,
      [(i + 1) * 100],
    ]),
  );

describe("Karte am Zeitpunkt: Haus", () => {
  it("Uhrzeit des Hauses und die eingeschalteten Reihen", () => {
    const readout = pointReadout(
      0,
      inputOf("house", HOUSE, ["pv", "consumption", "soc"]),
      env("de"),
    );
    expect(readout.title).toBe("11:10 Uhr");
    expect(rowsOf(readout)).toEqual([
      ["PV", "3,9 kW"],
      ["Verbrauch", "293 W"],
      ["Batterie", "49 %"],
    ]);
    expect(readout.rows.map((row) => [row.color, row.mark])).toEqual([
      ["pv", "line"],
      ["home", "line"],
      ["battery", "dash"],
    ]);
  });

  it("englisch: Uhrzeit ohne Zusatz, eigene Zahlen", () => {
    const readout = pointReadout(0, inputOf("house", HOUSE, ["pv", "soc"]), env("en"));
    expect(plain(readout.title)).toBe("11:10 AM");
    expect(rowsOf(readout)).toEqual([
      ["PV", "3.9 kW"],
      ["Battery", "49%"],
    ]);
  });

  it.each([
    [-1200, -2400, "Einspeisung", "1,2 kW", "Batterie lädt", "2,4 kW"],
    [1200, 2400, "Netzbezug", "1,2 kW", "Batterie entlädt", "2,4 kW"],
    [-0.3, 0.3, "Netzbezug", "0 W", "Batterie", "0 W"],
    [null, null, "Netz", "–", "Batterie kW", "–"],
  ])("Netz %s W, Batterie %s W ohne Vorzeichen", (grid, battery, ...texts) => {
    const values = { "pv.power": [1], "grid.power": [grid], "battery.power": [battery] };
    const readout = pointReadout(0, inputOf("house", values, ["grid", "battery"]), env("de"));
    expect(rowsOf(readout).flat()).toEqual(texts);
  });

  it("fehlt der Messwert, steht dort „–“", () => {
    const values = { "pv.power": [100], "grid.power": [null], "battery.soc": [null] };
    const input = inputOf("house", values, ["pv", "consumption", "soc"]);
    expect(rowsOf(pointReadout(0, input, env("de")))).toEqual([
      ["PV", "100 W"],
      ["Verbrauch", "–"],
      ["Batterie", "–"],
    ]);
  });
});

describe("Karte am Zeitpunkt: Geräte", () => {
  const rows = (values: Record<string, (number | null)[]>, locale: "de" | "en" = "de") =>
    rowsOf(pointReadout(0, inputOf("devices", values), env(locale)));

  it("sechs Geräte absteigend, ohne Rest", () => {
    expect(rows(devices(6)).map(([label]) => label)).toEqual(["F", "E", "D", "C", "B", "A"]);
  });

  it("sieben und acht Geräte: der Rest in einer Zeile mit Summe", () => {
    expect(rows(devices(7)).at(-1)).toEqual(["1 weiteres", "100 W"]);
    expect(rows(devices(8)).at(-1)).toEqual(["2 weitere", "300 W"]);
    expect(rows(devices(8))).toHaveLength(7);
    expect(rows(devices(8), "en").at(-1)).toEqual(["2 more", "300 W"]);
  });

  it("Geräte mit 0 W fehlen, ohne Messwert steht „–“ am Ende", () => {
    const values = {
      ...{ "consumer:a.power": [0.4], "consumer:b.power": [null] },
      ...{ "consumer:c.power": [80], "consumer:d.power": [0] },
    };
    expect(rows(values)).toEqual([
      ["C", "80 W"],
      ["B", "–"],
    ]);
  });

  it("Hinweis, wenn nichts läuft bzw. alle Werte fehlen", () => {
    const off = pointReadout(0, inputOf("devices", { "consumer:a.power": [0] }), env("de"));
    expect(off).toMatchObject({ rows: [], note: "Kein Gerät in Betrieb" });
    // Zeitpunkt nur durch eine andere Reihe bekannt
    const values = { "pv.power": [1], "consumer:a.power": [null] };
    const missing = pointReadout(0, inputOf("devices", values), env("en"));
    expect(missing).toMatchObject({ rows: [], note: "No values" });
  });
});

describe("Karte des Zeitraums: Haus", () => {
  const ALL = ["pv", "consumption", "soc", "grid", "battery"];
  /** 110 Minuten: PV 3 kW, Batterie lädt 2,4 kW, kein Netz; die letzte Minute zählt nicht mit */
  const SUNNY = {
    "pv.power": [...times(110, 3000), 60_000],
    "grid.power": times(111, 0),
    "battery.power": times(111, -2400),
    "battery.soc": Array.from({ length: 111 }, (_, i) => 40 + (i * 40) / 109),
  };
  const read = (values: Record<string, (number | null)[]>, visible: string[], to: number) =>
    rangeReadout({ from: 0, to }, inputOf("house", values, visible), env("de"));

  it("Dauer, Energie, Änderung des Ladestands, Netzbezug und Autarkie", () => {
    const readout = read(SUNNY, ["pv", "consumption", "soc"], 110);
    expect(readout.title).toBe("11:10–13:00 · 1 h 50 min");
    expect(rowsOf(readout)).toEqual([
      ["PV", "5,5 kWh"],
      ["Verbrauch", "1,1 kWh"],
      ["Batterie", "+40 %"],
      ["Netzbezug", "0 Wh"],
      ["Autarkie", "100 %"],
    ]);
    expect(readout.rows.at(-2)).not.toHaveProperty("mark");
  });

  it("englisch", () => {
    const readout = rangeReadout({ from: 0, to: 60 }, inputOf("house", SUNNY, ["soc"]), env("en"));
    expect(plain(readout.title)).toBe("11:10 AM–12:10 PM · 1 h 00 min");
    expect(rowsOf(readout)).toEqual([
      ["Battery", "+22%"],
      ["Grid import", "0 Wh"],
      ["Autarky", "100%"],
    ]);
  });

  it("Bezug und Einspeisung bzw. Laden und Entladen getrennt", () => {
    const values = {
      "pv.power": [...times(30, 0), ...times(30, 2000)],
      "grid.power": [...times(30, 600), ...times(30, -400)],
      "battery.power": [...times(30, 400), ...times(30, -600)],
    };
    const readout = read({ ...values, "battery.soc": [50] }, ALL, 59);
    expect(rowsOf(readout).map(([label]) => label)).toEqual([
      ...["PV", "Verbrauch", "Batterie", "Batterie geladen", "Batterie entladen"],
      ...["Netzbezug", "Einspeisung", "Autarkie"],
    ]);
    const full = Object.fromEntries(rowsOf(read(values, ["grid", "battery"], 60)));
    // Letzter Index ist 59: bis vor 60 zählt jede Minute
    expect(full).toEqual({
      ...{ "Batterie geladen": "300 Wh", "Batterie entladen": "200 Wh" },
      ...{ Netzbezug: "300 Wh", Einspeisung: "200 Wh", Autarkie: "70 %" },
    });
    expect(readout.rows.find((row) => row.label === "Netzbezug")).toMatchObject({ color: "grid" });
  });

  it("Lücke im Netz: Verbrauch und Autarkie zählen nur Minuten mit Netzwert", () => {
    const values = {
      "pv.power": times(60, 1000),
      "grid.power": [...times(30, 1000), ...times(30, null)],
    };
    expect(rowsOf(read(values, ["pv", "consumption"], 60))).toEqual([
      ["PV", "1,0 kWh"],
      ["Verbrauch", "1,0 kWh"],
      ["Netzbezug", "500 Wh"],
      ["Autarkie", "50 %"],
    ]);
  });

  it("ohne Netzwerte „–“ statt 0", () => {
    expect(rowsOf(read({ "pv.power": times(10, 600) }, ["consumption", "soc", "grid"], 9))).toEqual(
      ["Verbrauch", "Batterie", "Netzbezug", "Einspeisung", "Autarkie"].map((label) => [
        label,
        "–",
      ]),
    );
  });

  it("Tag mit Zeitumstellung: Dauer aus den Zeitpunkten, 25 Stunden", () => {
    // 25. Oktober 2026, 00:00 Uhr in Berlin; um 3 Uhr wird die Uhr zurückgestellt
    const midnight = Date.UTC(2026, 9, 24, 22);
    const points = Array.from({ length: 25 * 60 }, (_, i) => {
      const value = { avg: 60, min: 60, max: 60, energy: null };
      return { ts: midnight + i * MINUTE, ...value };
    });
    const samples = daySamples({ resolution: "1m", series: [{ key: "grid.power", points }] });
    const input: DayInput = { ...inputOf("house", {}, ["consumption"]), samples };
    const spring = rangeReadout({ from: 60, to: 240 }, input, env("de"));
    expect(spring.title).toBe("01:00–03:00 · 3 h 00 min");
    expect(rowsOf(spring)[0]).toEqual(["Verbrauch", "180 Wh"]);
    const all = rangeReadout({ from: 0, to: 1499 }, input, env("de"));
    expect(all.title).toBe("00:00–23:59 · 24 h 59 min");
    expect(rowsOf(all)[0]).toEqual(["Verbrauch", "1,5 kWh"]);
  });
});

describe("Karte des Zeitraums: Geräte", () => {
  it("Energie absteigend, 0 Wh fehlt, Rest in einer Zeile", () => {
    const values = Object.fromEntries(
      Object.entries(devices(8)).map(([key, [watts]]) => [key, times(61, watts ?? 0)]),
    );
    const readout = rangeReadout(
      { from: 0, to: 60 },
      inputOf("devices", { ...values, "consumer:z.power": times(61, 0) }),
      env("de"),
    );
    expect(rowsOf(readout)).toEqual([
      ...["H", "G", "F", "E", "D", "C"].map((name, i) => [name, `${800 - i * 100} Wh`]),
      ["2 weitere", "300 Wh"],
    ]);
  });

  it("nichts gelaufen", () => {
    const input = inputOf("devices", { "consumer:a.power": times(10, 0) });
    expect(rangeReadout({ from: 0, to: 5 }, input, env("de")).note).toBe("Kein Gerät in Betrieb");
  });
});

describe("readoutRows: Platz für die Karte", () => {
  const HOUSE_IDS = ["pv", "consumption", "grid", "battery", "soc"];
  /** Alle Kombinationen eingeschalteter Reihen */
  const choices = Array.from({ length: 2 ** HOUSE_IDS.length - 1 }, (_, mask) =>
    HOUSE_IDS.filter((_id, bit) => ((mask + 1) >> bit) & 1),
  );

  it.each(choices.map((visible) => [visible.join(", "), visible]))("Haus: %s", (_name, visible) => {
    const values = Object.fromEntries(
      Object.entries(HOUSE).map(([key, [value]]) => [key, times(2, value ?? 0)]),
    );
    const input = inputOf("house", values, visible);
    const reserved = readoutRows("house", input.defs);
    expect(pointReadout(0, input, env("de")).rows.length).toBeLessThanOrEqual(reserved);
    expect(rangeReadout({ from: 0, to: 1 }, input, env("de")).rows).toHaveLength(reserved);
  });

  it.each([1, 6, 7, 8])("%i Geräte", (count) => {
    const values = Object.entries(devices(count)).map(([key, [watts]]) => [key, times(2, watts)]);
    const input = inputOf("devices", Object.fromEntries(values) as Record<string, number[]>);
    const reserved = readoutRows("devices", input.defs);
    expect(pointReadout(0, input, env("de")).rows).toHaveLength(reserved);
    expect(rangeReadout({ from: 0, to: 1 }, input, env("de")).rows).toHaveLength(reserved);
  });
});

describe("Karte an den Balken", () => {
  const bucket = (label: string, values: Partial<EnergyBucket> = {}): EnergyBucket => ({
    ...{ start: 0, label, gridImport: 5200, gridExport: 0, pv: 2200, consumption: 7200 },
    ...{ batteryCharge: 200, batteryDischarge: 0, consumers: {}, cost: 1.25 },
    ...values,
  });
  const EMPTY = {
    ...{ gridImport: 0, gridExport: 0, pv: 0, consumption: 0 },
    ...{ batteryCharge: 0, batteryDischarge: 0, cost: null },
  };
  const read = (
    period: string,
    buckets: EnergyBucket[],
    span = { from: 0, to: buckets.length - 1 },
    locale: "de" | "en" = "de",
  ) => bucketReadout(span, { period, buckets, currency: "EUR" } as EnergyReport, env(locale));

  it("ein Tag: Energie, Autarkie und Kosten", () => {
    const readout = read("week", [bucket("2026-12-12")]);
    expect(readout.title).toBe("Sa., 12. Dezember");
    expect(readout.rows).toHaveLength(6);
    expect(rowsOf(readout)).toEqual([
      ["PV", "2,2 kWh"],
      ["Eigenversorgung", "2,0 kWh"],
      ["Netzbezug", "5,2 kWh"],
      ["Verbrauch", "7,2 kWh"],
      ["Autarkie", "28 %"],
      ["Kosten", "1,25 €"],
    ]);
    expect(readout.rows.map((row) => row.color)).toEqual([
      "pv",
      "home",
      "grid",
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("mehrere Tage: beide Enden zählen mit", () => {
    const days = Array.from({ length: 7 }, (_, i) =>
      bucket(`2026-12-${String(i + 7).padStart(2, "0")}`),
    );
    const all = read("month", days);
    expect(all.title).toBe("7.–13. Dezember 2026");
    expect(Object.fromEntries(rowsOf(all))).toMatchObject({ PV: "15,4 kWh", Kosten: "8,75 €" });
    const three = read("month", days, { from: 1, to: 3 });
    expect(three.title).toBe("8.–10. Dezember 2026");
    expect(rowsOf(three)[0]).toEqual(["PV", "6,6 kWh"]);
  });

  it.each([
    ["week", ["2026-12-12"], "en", "Sat, December 12"],
    ["week", ["2026-06-29", "2026-07-05"], "de", "29. Juni – 5. Juli 2026"],
    ["month", ["2026-12-07", "2026-12-13"], "en", "December 7 – 13, 2026"],
    ["year", ["2026-06"], "de", "Juni 2026"],
    ["year", ["2026-06", "2026-08"], "de", "Juni–August 2026"],
    ["year", ["2026-06", "2026-08"], "en", "June – August 2026"],
  ] as const)("Titel %s %j (%s)", (period, labels, locale, title) => {
    const readout = read(
      period,
      labels.map((label) => bucket(label)),
      undefined,
      locale,
    );
    expect(plain(readout.title)).toBe(title);
  });

  it("Kosten: Summe der bekannten Werte, ohne Kosten fehlt die Zeile", () => {
    const costs = (...values: (number | null)[]) => {
      const days = values.map((cost, i) => bucket(`2026-12-0${i + 1}`, { cost }));
      return rowsOf(read("week", days)).filter(([label]) => label === "Kosten");
    };
    expect(costs(1, null, 0.5)).toEqual([["Kosten", "1,50 €"]]);
    expect(costs(null, null)).toEqual([]);
  });

  it("Erlös unter den Kosten: Summe der Balken, 0 zählt, ohne Vergütung fehlt die Zeile", () => {
    const rows = (...values: (number | null | undefined)[]) => {
      const days = values.map((earnings, i) => bucket(`2026-12-0${i + 1}`, { earnings }));
      return rowsOf(read("week", days)).slice(5);
    };
    expect(rows(1.4)).toEqual([
      ["Kosten", "1,25 €"],
      ["Erlös", "1,40 €"],
    ]);
    expect(rows(1.4, 0, 0.25)[1]).toEqual(["Erlös", "1,65 €"]);
    expect(rows(0)[1]).toEqual(["Erlös", "0,00 €"]);
    expect(rows(null)).toEqual([["Kosten", "1,25 €"]]);
    // Älterer Core ohne das Feld
    expect(rows(undefined)).toEqual([["Kosten", "1,25 €"]]);
  });

  it("Erlös ohne Tarif in Euro, Kosten fehlen wie bisher", () => {
    const day = bucket("2026-12-12", { cost: null, earnings: 1.4 });
    const report = { period: "week", buckets: [day], currency: null } as unknown as EnergyReport;
    const rows = rowsOf(bucketReadout({ from: 0, to: 0 }, report, env("de")));
    expect(rows.slice(5)).toEqual([["Erlös", "1,40 €"]]);
  });

  it("Platz für sieben Zeilen nur mit Erlös", () => {
    const count = (earnings?: number | null) =>
      bucketRowCount({ totals: bucket("2026-12-12", { earnings }) });
    expect([count(0), count(1.4), count(null), count()]).toEqual([7, 7, 6, 6]);
  });

  it("ohne Messwerte „Keine Werte“", () => {
    const readout = read("week", [bucket("2026-12-12", EMPTY)]);
    expect(readout).toEqual({ title: "Sa., 12. Dezember", rows: [], note: "Keine Werte" });
    // Ein leerer Tag im Zeitraum zählt als 0
    const mixed = read("week", [bucket("2026-12-12"), bucket("2026-12-13", EMPTY)]);
    expect(rowsOf(mixed)[0]).toEqual(["PV", "2,2 kWh"]);
  });

  it("Netzladen der Batterie: Netzbezug wie im Bericht, Eigenversorgung nie negativ", () => {
    const readout = read("week", [bucket("2026-12-12", { gridImport: 9000 })]);
    expect(rowsOf(readout).slice(1, 5)).toEqual([
      ["Eigenversorgung", "0 Wh"],
      ["Netzbezug", "9,0 kWh"],
      ["Verbrauch", "7,2 kWh"],
      ["Autarkie", "0 %"],
    ]);
  });
});
