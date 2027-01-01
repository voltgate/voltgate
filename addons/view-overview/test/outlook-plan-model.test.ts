import type { OutlookSlot, OutlookStorage } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { overlaps } from "../src/outlook-plan-labels.js";
import {
  planChart,
  planLabel,
  planReadout,
  stepIndex,
  stepsOf,
} from "../src/outlook-plan-model.js";
import {
  curve,
  EMPTY,
  envOf,
  H,
  IDLE,
  mode,
  NIGHT,
  NOW,
  planFor,
  STORAGE,
} from "./outlook-fixtures.js";

const env = envOf();
const chartOf = (storage: OutlookStorage = STORAGE, slots: OutlookSlot[] = NIGHT) => {
  const { plan, outlook } = planFor(storage, slots);
  return planChart(outlook, plan, env);
};

describe("planChart", () => {
  it("Kurve, Spalten, PV-Streifen, Achse in Prozent der Fläche", () => {
    const chart = chartOf();
    expect(chart.curve[0]).toEqual({ x: 0, y: 15 });
    expect(chart.curve.at(-1)).toEqual({ x: 100, y: 76 });
    expect(chart.columns).toEqual([
      { mode: "charge", left: 37.5, width: 1.04 },
      { mode: "charge", left: 41.67, width: 1.04 },
      { mode: "charge", left: 48.96, width: 1.04 },
    ]);
    expect(chart.sun).toEqual([{ left: 66.67, width: 20.83 }]);
    expect(chart.marks).toEqual([
      { left: 25, label: "0 Uhr" },
      { left: 50, label: "6" },
      { left: 75, label: "12" },
    ]);
    expect(chart.end).toBe("18:00");
    expect(chart.reserve).toBeNull();
  });

  it("ohne PV-Prognose kein Streifen; Marken zu nah am Rand entfallen", () => {
    const { plan, outlook } = planFor(STORAGE);
    expect(planChart({ ...outlook, pv: null }, plan, env).sun).toEqual([]);
    const from = NOW - 0.5 * H;
    const shifted = planChart({ ...outlook, from, to: from + 24 * H }, plan, env);
    expect(shifted.marks.map(({ label }) => label)).toEqual(["0 Uhr", "6", "12"]);
    expect(shifted.end).toBe("17:30");
  });

  it("Reserve nur, wenn der Plan sie erreicht", () => {
    expect(chartOf(EMPTY, []).reserve).toMatchObject({ y: 90, text: "Reserve 10 %" });
    expect(chartOf(EMPTY, []).reserve?.spot).not.toBeNull();
    expect(chartOf(IDLE, []).reserve).toBeNull();
  });

  const points = (storage: OutlookStorage, slots: OutlookSlot[]) =>
    chartOf(storage, slots).points.map(({ x, text }) => [x, text]);

  it("Punkte: jetzt und Ladeziel, Beginn des Haltens bzw. Tiefststand", () => {
    expect(points(STORAGE, NIGHT)).toEqual([
      [0, "85 %"],
      [50, "43 %"],
    ]);
    expect(points(IDLE, [mode(8, 10, "hold")])).toEqual([
      [0, "85 %"],
      [33.33, "60 %"],
    ]);
    expect(points(IDLE, [])).toEqual([
      [0, "85 %"],
      [66.67, "34 %"],
    ]);
    const rising = { ...IDLE, soc: curve([0, 20], [24, 90]) };
    expect(points(rising, [])).toEqual([[0, "20 %"]]);
  });

  it("lädt der Plan gerade, entfällt die Beschriftung „jetzt“", () => {
    expect(points(STORAGE, [mode(0, 1, "charge"), ...NIGHT])).toEqual([[50, "43 %"]]);
  });
});

describe("planChart: Beschriftungen in engen Lagen", () => {
  /** Alle Beschriftungen gesetzt, in der Fläche (oben mit Kopfraum) und ohne Überdeckung */
  function expectClear(storage: OutlookStorage, slots: OutlookSlot[]) {
    const chart = chartOf(storage, slots);
    const spots = [...chart.points.map(({ spot }) => spot), chart.reserve && chart.reserve.spot];
    const boxes = spots.flatMap((spot) => (spot ? [spot.box] : []));
    expect(chart.points.every(({ spot }) => spot !== null)).toBe(true);
    for (const [i, box] of boxes.entries()) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(100);
      expect(box.top).toBeGreaterThanOrEqual(-11);
      expect(box.bottom).toBeLessThanOrEqual(100);
      expect(boxes.slice(i + 1).some((other) => overlaps(box, other))).toBe(false);
    }
  }

  it.each([
    ["Grundfall", STORAGE, NIGHT],
    [
      "Laden in der ersten Stunde",
      { ...STORAGE, soc: curve([0, 30], [0.5, 29], [1, 43], [24, 20]) },
      [mode(0.5, 1, "charge")],
    ],
    [
      "Ziel am rechten Rand",
      { ...STORAGE, soc: curve([0, 80], [23, 20], [24, 52]), targetSoc: 52 },
      [mode(23, 24, "charge")],
    ],
    [
      "voll am rechten Rand",
      { ...STORAGE, soc: curve([0, 80], [20, 20], [24, 100]), targetSoc: 100 },
      [mode(20, 24, "charge")],
    ],
    ["voll", { ...IDLE, soc: curve([0, 100], [12, 97], [24, 100]) }, []],
    ["leer", { ...EMPTY, reserveSoc: 0, soc: curve([0, 2], [3, 0], [24, 0]) }, []],
    ["Reserve", EMPTY, []],
  ] as [string, OutlookStorage, OutlookSlot[]][])("%s", (_, storage, slots) => {
    expectClear(storage, slots);
  });
});

describe("planChart: Texte an den Linien", () => {
  const levels = (storage: OutlookStorage, slots: OutlookSlot[]) =>
    chartOf(storage, slots).levels.map(({ text }) => text);

  it("100 und 50 %, außer ein Wert an der Kurve braucht den Platz", () => {
    expect(levels(STORAGE, NIGHT)).toEqual(["100 %", "50 %"]);
    const full = { ...STORAGE, soc: curve([0, 80], [20, 20], [24, 100]), targetSoc: 100 };
    expect(levels(full, [mode(20, 24, "charge")])).toEqual(["50 %"]);
  });
});

describe("planChart: Plan endet vor den 24 h", () => {
  const short = (hours: number): OutlookStorage => ({
    ...EMPTY,
    soc: curve([0, 60], [hours / 2, 10], [hours, 10]),
  });
  const shortChart = (hours: number, pricesEnd: number | null) => {
    const { plan, outlook } = planFor(short(hours));
    const slots = [{ start: NOW, end: NOW + (pricesEnd ?? 0) * H, value: 20 }];
    return planChart({ ...outlook, prices: pricesEnd === null ? null : { slots } }, plan, env);
  };

  it("Kurve endet dort, Rest mit Grund, ohne Texte bei 100 und 50 %", () => {
    const chart = shortChart(6, 6);
    expect(chart.curve.at(-1)).toEqual({ x: 25, y: 90 });
    expect(chart.rest).toEqual({ left: 25, text: "Preise noch nicht bekannt", fits: true });
    expect(chart.levels).toEqual([]);
    expect(chart.end).toBe("18:00");
    expect(chart.points.every(({ spot }) => spot !== null && spot.box.right <= 25)).toBe(true);
  });

  it("enden die Preise später oder fehlen sie, heißt es „Noch kein Plan“", () => {
    expect(shortChart(6, 24).rest?.text).toBe("Noch kein Plan");
    expect(shortChart(6, null).rest?.text).toBe("Noch kein Plan");
  });

  it("schmaler Rest ohne Text in der Fläche; 30 s Abstand sind kein Rest", () => {
    expect(shortChart(20, 20).rest).toMatchObject({ fits: false });
    expect(shortChart(24 - 30 / 3600, 24).rest).toBeNull();
  });
});

describe("Ablesen", () => {
  const scene = (storage = STORAGE, slots = NIGHT) => {
    const { plan, outlook } = planFor(storage, slots);
    return { plan, outlook, steps: stepsOf(plan) };
  };
  const rows = (range: { from: number; to: number }, source = scene()) => {
    const readout = planReadout(range, source, env);
    return [readout?.title, ...(readout?.rows.map((row) => `${row.label} ${row.value}`) ?? [])];
  };

  it("Viertelstunden ab jetzt bis zum Ende, am Anfang und Ende kürzer", () => {
    expect(stepsOf(planFor(STORAGE).plan)).toHaveLength(96);
    const soc = [NOW + 5 * 60_000, NOW + 40 * 60_000].map((ts) => ({ ts, value: 50 }));
    const steps = stepsOf(planFor({ ...STORAGE, soc }).plan);
    const minutes = steps.map(({ start, end }) => [(start - NOW) / 60_000, (end - NOW) / 60_000]);
    expect(minutes).toEqual([
      [5, 15],
      [15, 30],
      [30, 40],
    ]);
  });

  it("Ladestand mit Netzladen und Preis, ohne Netzladen, beim Aufheben, ohne Preis", () => {
    expect(rows({ from: 36, to: 36 })).toEqual([
      "03:00–03:15",
      ...["Ladestand 20 → 28 %", "Netzladen bis 4,0 kW", "Strompreis 17,0 ct"],
    ]);
    expect(rows({ from: 0, to: 0 })).toEqual([
      ...["18:00–18:15", "Ladestand 85 → 83 %", "Strompreis 17,0 ct"],
    ]);
    const held = { ...IDLE, soc: curve([0, 50], [2, 50], [24, 20]) };
    const source = scene(held, [mode(0, 2, "hold")]);
    const outlook = { ...source.outlook, prices: null };
    expect(rows({ from: 1, to: 1 }, { ...source, outlook })).toEqual([
      ...["18:15–18:30", "Ladestand 50 %", "Aufheben aktiv"],
    ]);
  });

  it("aufgezogener Zeitraum: nur Uhrzeiten und Ladestand", () => {
    expect(rows({ from: 36, to: 47 })).toEqual(["03:00–06:00", "Ladestand 20 → 43 %"]);
    expect(planReadout({ from: 200, to: 200 }, scene(), env)).toBeNull();
  });

  it("gleiche Viertelstunde nach einem Neuladen, in der Vergangenheit keine", () => {
    const { steps } = scene();
    const moved = steps.slice(1);
    expect(stepIndex(moved, steps[5]?.start ?? 0)).toBe(4);
    expect(stepIndex(moved, steps[0]?.start ?? 0)).toBeNull();
    expect(stepIndex(steps, NOW + 7 * 60_000)).toBe(0);
  });

  it("zugänglicher Name mit Ladestand und Zeiten", () => {
    const { plan, outlook } = scene();
    expect(planLabel(outlook, plan, env)).toBe(
      "Geplanter Ladestand: jetzt 85 %, um 18:00 24 %. Netzladen 03:00–03:15, 04:00–04:15, 05:45–06:00",
    );
  });
});
