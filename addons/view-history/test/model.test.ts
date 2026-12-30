import type { EnergyReport, HistorySeries } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  barsOf,
  canGoForward,
  chartData,
  csvKeys,
  dayCsvUrl,
  DEFAULT_VISIBLE,
  defaultVisible,
  DEVICE_COLORS,
  deviceEnergy,
  duration,
  hiddenSeries,
  keysOf,
  money,
  MAX_ENTRIES,
  percent,
  periodStart,
  roomEnergy,
  selectableBuckets,
  seriesDefs,
  sessionFilters,
  sessionQuery,
  shiftDate,
  startText,
  visibleSeries,
} from "../src/model.js";
import { daySamples } from "../src/samples.js";

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

const totals = {
  ...{ gridImport: 0, gridExport: 0, pv: 0, batteryCharge: 0, batteryDischarge: 0 },
  ...{ consumption: 0, consumers: {}, cost: null },
};

describe("Modell der Historie", () => {
  it("Haus: Reihen der Anlage, PV, Verbrauch und Ladestand sichtbar", () => {
    const defs = seriesDefs(t, [{ id: "wallbox", name: "Wallbox" }], "house");
    expect(defs.map((d) => d.id)).toEqual(["pv", "consumption", "soc", "grid", "battery"]);
    expect(defaultVisible("house", defs)).toEqual(DEFAULT_VISIBLE);
    expect(defs[0]).toMatchObject({ color: "pv", fill: true });
    expect(defs[2]).toMatchObject({ axis: "percent", dash: [5, 4], keys: ["battery.soc"] });
    expect(DEFAULT_VISIBLE).toEqual(["pv", "consumption", "soc"]);
    expect(keysOf(defs, DEFAULT_VISIBLE)).toEqual([
      "pv.power",
      "grid.power",
      "battery.power",
      "battery.soc",
    ]);
  });

  it("Ausgeblendete Reihen: absteigend nach Energie, gleiche in fester Reihenfolge, ohne Wert zuletzt", () => {
    const house = seriesDefs(t, [], "house");
    const day = { ...totals, gridImport: 900, gridExport: 9000, batteryDischarge: 1200 };
    const idsOf = (list: { id: string; wh: number | null }[]) => list.map((e) => [e.id, e.wh]);
    expect(idsOf(hiddenSeries(house, ["pv"], day))).toEqual([
      ...[
        ["battery", 1200],
        ["grid", 900],
        ["consumption", 0],
        ["soc", null],
      ],
    ]);
    const devices = ["a", "b", "c", "d"].map((id) => ({ id, name: id.toUpperCase() }));
    const defs = seriesDefs(t, devices, "devices");
    const used = { ...totals, consumers: { b: 50, c: 700, d: 50 } };
    expect(idsOf(hiddenSeries(defs, [], used))).toEqual([
      ...[
        ["consumer:c", 700],
        ["consumer:b", 50],
        ["consumer:d", 50],
        ["consumer:a", null],
      ],
    ]);
    expect(
      hiddenSeries(
        defs,
        defs.map((d) => d.id),
        used,
      ),
    ).toEqual([]);
  });

  it("Geräte: eine Reihe je Verbraucher mit eigener Farbe, alle sichtbar", () => {
    const consumers = Array.from({ length: DEVICE_COLORS.length + 1 }, (_, i) => ({
      id: `d${i}`,
      name: `Gerät ${i}`,
    }));
    const defs = seriesDefs(t, consumers, "devices");
    expect(defs[0]).toEqual({
      id: "consumer:d0",
      label: "Gerät 0",
      color: DEVICE_COLORS[0],
      keys: ["consumer:d0.power"],
    });
    expect(new Set(defs.slice(0, DEVICE_COLORS.length).map((d) => d.color)).size).toBe(
      DEVICE_COLORS.length,
    );
    expect(defs.at(-1)?.color).toBe(DEVICE_COLORS[0]);
    expect(defaultVisible("devices", defs)).toEqual(defs.map((d) => d.id));
    expect(seriesDefs(t, [], "devices")).toEqual([]);
  });

  it("sichtbare Reihen: eigene Auswahl vor dem Standard, unbekannte Ids zählen nicht", () => {
    const house = seriesDefs(t, []);
    expect(visibleSeries("house", house, {})).toEqual(DEFAULT_VISIBLE);
    expect(visibleSeries("house", house, { soc: false, grid: true, "consumer:weg": true })).toEqual(
      ["pv", "consumption", "grid"],
    );
    const devices = seriesDefs(
      t,
      [
        { id: "a", name: "A" },
        { id: "neu", name: "Neu" },
      ],
      "devices",
    );
    expect(visibleSeries("devices", devices, { "consumer:a": false })).toEqual(["consumer:neu"]);
  });

  it("gemeinsame Zeitachse mit Lücken; Verbrauch = Netz + PV + Batterie", () => {
    const point = (ts: number, avg: number) => ({ ts, avg, min: avg, max: avg, energy: null });
    const result: HistorySeries = {
      resolution: "1m",
      series: [
        { key: "pv.power", points: [point(1, 1000), point(2, 2000)] },
        { key: "grid.power", points: [point(1, 300)] },
        { key: "battery.power", points: [point(1, -100)] },
      ],
    };
    const defs = seriesDefs(t, []);
    const data = chartData(daySamples(result), defs.slice(0, 2));
    expect(data.timestamps).toEqual([1, 2]);
    expect(data.series[0]).toMatchObject({ color: "pv", fill: true, values: [1000, 2000] });
    expect(data.series[1]).toMatchObject({ color: "home", values: [1200, null] });
    expect(data.series[1]).not.toHaveProperty("keys");
  });

  it("CSV des Tages mit allen Reihen im Minutentakt", () => {
    const url = dayCsvUrl({ from: 1, to: 2 }, csvKeys([{ id: "wb" }]));
    const params = new URL(url, "http://x").searchParams;
    expect(url.startsWith("/api/v1/history/series.csv?")).toBe(true);
    expect(params.get("key")).toBe(
      "pv.power,grid.power,battery.power,battery.soc,home.power,consumer:wb.power",
    );
    expect([params.get("from"), params.get("to"), params.get("resolution")]).toEqual([
      "1",
      "2",
      "1m",
    ]);
  });

  it("Filter der Sitzungen: Alle und geregelte Verbraucher", () => {
    const consumers = [
      { id: "wb", name: "Wallbox", kind: "charger" },
      { id: "m", name: "Zähler", kind: "meter" },
    ];
    expect(sessionFilters(consumers, "Alle")).toEqual([
      { value: "", label: "Alle" },
      { value: "wb", label: "Wallbox" },
    ]);
  });

  it("Balken: Verbrauch aus Eigenversorgung und Netzbezug", () => {
    const report = {
      period: "week",
      buckets: [
        { start: 0, label: "2026-06-01", ...totals, pv: 4000, consumption: 3000, gridImport: 1000 },
        { start: 1, label: "2026-06-02", ...totals, pv: 0, consumption: 2000, gridImport: 2000 },
      ],
    } as unknown as EnergyReport;
    const { bars, max } = barsOf(report, t, "de");
    expect(max).toBe(4000);
    expect(bars[0]).toMatchObject({ pv: 4000, self: 2000, grid: 1000 });
    expect(bars[0]?.label).toMatch(/^Mo/);
    expect(bars[1]).toMatchObject({ self: 0, grid: 2000 });
  });

  it("wählbare Balken: bis heute, ohne bekanntes Heute alle", () => {
    const labels = (...list: string[]) => list.map((label) => ({ label }));
    const days = labels("2026-06-01", "2026-06-02", "2026-06-03");
    expect(selectableBuckets(days, "2026-06-02")).toBe(2);
    expect(selectableBuckets(days, "2026-07-01")).toBe(3);
    expect(selectableBuckets(days, null)).toBe(3);
    expect(selectableBuckets(labels("2026-05", "2026-06", "2026-07"), "2026-06-02")).toBe(2);
  });

  it("Beginn des Zeitraums: Tag, Woche ab Montag, Monat, Jahr", () => {
    // 2026-06-04 ist ein Donnerstag
    expect(periodStart("2026-06-04", "day")).toBe("2026-06-04");
    expect(periodStart("2026-06-04", "week")).toBe("2026-06-01");
    expect(periodStart("2026-06-07", "week")).toBe("2026-06-01");
    expect(periodStart("2026-06-01", "week")).toBe("2026-06-01");
    expect(periodStart("2026-06-04", "month")).toBe("2026-06-01");
    expect(periodStart("2026-06-04", "year")).toBe("2026-01-01");
  });

  it("weiterblättern nur bis zum laufenden Zeitraum", () => {
    const today = "2026-06-04";
    expect(canGoForward("2026-06-03", "day", today)).toBe(true);
    expect(canGoForward(today, "day", today)).toBe(false);
    expect(canGoForward("2026-05-28", "week", today)).toBe(true);
    expect(canGoForward("2026-06-01", "week", today)).toBe(false);
    expect(canGoForward("2026-05-01", "month", today)).toBe(true);
    expect(canGoForward("2026-06-01", "month", today)).toBe(false);
    expect(canGoForward("2025-01-01", "year", today)).toBe(true);
    expect(canGoForward("2026-01-01", "year", today)).toBe(false);
    // Ohne bekanntes Heute nie
    expect(canGoForward("2020-01-01", "day", null)).toBe(false);
  });

  it("blättert über Tage, Wochen, Monate und Jahre", () => {
    expect(shiftDate("2026-03-31", "day", 1)).toBe("2026-04-01");
    expect(shiftDate("2026-06-03", "week", -1)).toBe("2026-05-27");
    expect(shiftDate("2026-01-31", "month", 1)).toBe("2026-02-01");
    expect(shiftDate("2026-06-03", "year", -1)).toBe("2025-01-01");
  });

  it("Texte: Prozent, Geld, Dauer, Abfrage", () => {
    // ICU trennt mit schmalem Leerzeichen
    const plain = (text: string) => text.replace(/\s/gu, " ");
    expect(plain(percent(0.756, "de"))).toBe("76 %");
    expect(percent(null, "de")).toBe("–");
    expect(plain(money(1.5, "EUR", "de"))).toBe("1,50 €");
    expect(duration(3_900, t)).toBe('view-history.duration.hours {"hours":1,"minutes":"05"}');
    expect(duration(1_500, t)).toBe('view-history.duration.minutes {"minutes":"25"}');
    const session = { start: Date.UTC(2026, 5, 1, 9) } as Parameters<typeof startText>[0];
    const env = { locale: "de", timezone: "Europe/Berlin" };
    expect(startText(session, "day", env)).toBe("11:00");
    expect(startText(session, "week", env)).toBe("01.06.26, 11:00");
    expect(sessionQuery("wallbox", 1, 2)).toBe("?consumer=wallbox&from=1&to=2");
    expect(sessionQuery("", null, null)).toBe("");
  });
});

describe("Verbrauch nach Raum", () => {
  const rooms = ["bad", "garage", "keller", "kueche", "flur", "buero", "dach"].map((id) => ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
  }));
  const withEnergy = (consumers: Record<string, number>, consumption = 10_000) => ({
    ...totals,
    consumption,
    consumers,
  });

  it("sortiert absteigend, summiert mehrere Verbraucher eines Raums, Rest als „Übrige“", () => {
    const assets = [
      { id: "wallbox", room: "garage" },
      { id: "werkbank", room: "garage" },
      { id: "truhe", room: "keller" },
      { id: "fernseher", room: null },
    ];
    const energy = withEnergy({ wallbox: 3000, werkbank: 500, truhe: 4000, fernseher: 700 });
    expect(roomEnergy(energy, assets, rooms)).toEqual({
      entries: [
        { id: "keller", name: "Keller", wh: 4000 },
        { id: "garage", name: "Garage", wh: 3500 },
      ],
      // Verbraucher ohne Raum und Hauslast gehen in „Übrige“
      rest: 2500,
    });
  });

  it("höchstens sechs Räume, die übrigen zählen zu „Übrige“", () => {
    const assets = rooms.map((room) => ({ id: `d-${room.id}`, room: room.id }));
    const consumers = Object.fromEntries(rooms.map((room, i) => [`d-${room.id}`, (i + 1) * 100]));
    const result = roomEnergy(withEnergy(consumers, 2800), assets, rooms);
    expect(result?.entries).toHaveLength(MAX_ENTRIES);
    expect(result?.entries[0]).toMatchObject({ id: "dach", wh: 700 });
    expect(result?.entries.map((room) => room.id)).not.toContain("bad");
    expect(result?.rest).toBe(100);
  });

  it("„Übrige“ nie negativ", () => {
    const result = roomEnergy(
      withEnergy({ truhe: 900 }, 800),
      [{ id: "truhe", room: "keller" }],
      rooms,
    );
    expect(result?.rest).toBe(0);
  });

  it("ohne Räume bzw. ohne Verbraucher in einem Raum `null`", () => {
    const energy = withEnergy({ truhe: 900 });
    expect(roomEnergy(energy, [{ id: "truhe", room: "keller" }], [])).toBeNull();
    expect(roomEnergy(energy, [{ id: "truhe", room: null }], rooms)).toBeNull();
  });
});

describe("Verbrauch nach Gerät", () => {
  const withEnergy = (consumers: Record<string, number>, consumption = 10_000) => ({
    ...totals,
    consumption,
    consumers,
  });

  it("Geräte absteigend mit Namen, unbekannte mit ID, Rest als „Übrige“", () => {
    const assets = [
      { id: "wallbox", name: "Wallbox" },
      { id: "truhe", name: "Truhe" },
    ];
    const energy = withEnergy({ truhe: 500, wallbox: 3000, alt: 200 });
    expect(deviceEnergy(energy, assets)).toEqual({
      entries: [
        { id: "wallbox", name: "Wallbox", wh: 3000 },
        { id: "truhe", name: "Truhe", wh: 500 },
        { id: "alt", name: "alt", wh: 200 },
      ],
      rest: 6300,
    });
  });

  it("höchstens sechs Geräte; ohne Verbraucher `null`", () => {
    const consumers = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [`d${i}`, (i + 1) * 100]),
    );
    const result = deviceEnergy(withEnergy(consumers, 3600), []);
    expect(result?.entries).toHaveLength(MAX_ENTRIES);
    expect(result?.entries[0]).toMatchObject({ id: "d7", wh: 800 });
    expect(result?.rest).toBe(300);
    expect(deviceEnergy(withEnergy({}), [])).toBeNull();
  });
});
