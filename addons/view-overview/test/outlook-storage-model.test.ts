import type { AssetOutlook, BatteryMode, OutlookStorage, Reason } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  headlineOf,
  hintsOf,
  planOf,
  precedingCharge,
  reserveAt,
  selfText,
  socAt,
  sourceText,
  valuesOf,
} from "../src/outlook-storage-model.js";
import {
  curve,
  EMPTY,
  envOf,
  forecast,
  H,
  IDLE,
  mode,
  NIGHT,
  NOW,
  outlookOf,
  planFor,
  price,
  STORAGE,
} from "./outlook-fixtures.js";

const env = envOf();
const head = (outlook: AssetOutlook, pause: Reason | null = null) =>
  headlineOf(outlook, pause, env);
const battery = (value: BatteryMode, key = "core.reason.normal", params = {}) => ({
  battery: { mode: value, reason: { key, params } },
});

describe("headlineOf: was die Regelung gerade tut, geht vor", () => {
  const charging = [forecast(STORAGE, [mode(-0.1, 0.5, "charge"), ...NIGHT])];

  it("1: Pause der Regelung, auch während geplantem Laden", () => {
    const pause = { key: "core.reason.gridStale" };
    expect(head(outlookOf(), pause)).toBe("Kein aktueller Netzwert");
    expect(head(outlookOf(charging, { battery: null }), pause)).toBe("Kein aktueller Netzwert");
  });

  it("2: Halten wegen eines Verbrauchers, Reserve nachladen, pausiertes Netzladen", () => {
    const hold = battery("hold", "core.reason.batteryHoldWhile", { consumer: "Wallbox" });
    expect(head(outlookOf(undefined, hold))).toBe("Speicher halten: Wallbox läuft");
    const reserve = battery("charge", "core.reason.reserveCharge");
    expect(head(outlookOf(undefined, reserve))).toBe("Lädt auf die Reserve nach");
    const paused = battery("normal", "core.reason.chargePaused");
    expect(head(outlookOf(charging, paused))).toBe("Netzladen pausiert: Hausanschluss ausgelastet");
  });

  it("3: Der Plan lädt und die Regelung auch: bis zum Ende des letzten Ladens", () => {
    expect(head(outlookOf(charging, battery("charge")))).toBe(
      "Lädt gerade aus dem Netz, bis 06:00 auf 43 %",
    );
    const without = [forecast({ ...STORAGE, targetSoc: null }, charging[0]?.slots)];
    expect(head(outlookOf(without, battery("charge")))).toContain("bis 06:00 auf 43 %");
  });

  it("4: Der Plan hält und die Regelung auch", () => {
    const holding = [forecast(IDLE, [mode(0, 2, "hold")])];
    expect(head(outlookOf(holding, battery("hold")))).toBe(
      "Hebt gerade Energie für teurere Stunden auf",
    );
  });

  it("5: ohne Entscheidung der Regelung nie „Lädt gerade“", () => {
    const waiting = "Wartet auf die Entscheidung der Regelung";
    expect(head(outlookOf(charging, { battery: null }))).toBe(waiting);
    const holding = [forecast(IDLE, [mode(0, 2, "hold")])];
    expect(head(outlookOf(holding, { battery: null }))).toBe(waiting);
  });
});

describe("headlineOf: was der Plan als Nächstes vorhat", () => {
  const planned = (storage: OutlookStorage, slots = NIGHT, now = NOW) =>
    head(outlookOf([forecast(storage, slots)], { from: now, to: now + 24 * H }));

  it("6 und 7: Netzladen, je nachdem ob die Reserve vorher erreicht ist", () => {
    expect(planned(STORAGE)).toBe("Versorgt das Haus bis 03:00 und lädt dann auf 43 % nach");
    const empty = { ...STORAGE, soc: curve([0, 40], [6, 11], [9, 10], [12, 43], [24, 20]) };
    expect(planned(empty)).toBe("Lädt ab 03:00 auf 43 % nach");
    // Reserve erst nach dem Laden
    const later = { ...STORAGE, soc: curve([0, 40], [9, 20], [12, 43], [24, 10]) };
    expect(planned(later)).toMatch(/^Versorgt das Haus bis 03:00/);
    expect(head(outlookOf(undefined, { battery: null }))).toMatch(/^Versorgt das Haus/);
  });

  it("8: Halten vor dem Netzladen", () => {
    expect(planned(IDLE, [mode(3, 5, "hold"), ...NIGHT])).toBe(
      "Hebt ab 21:00 Energie für teurere Stunden auf",
    );
  });

  it("9 und 10: Netzladen erst nach 24 h, morgen bzw. übermorgen", () => {
    const later = (storage: OutlookStorage, hours: number) =>
      planned({ ...storage, nextChargeAt: NOW + hours * H }, []);
    expect(later(IDLE, 28)).toBe("Versorgt das Haus, Netzladen erst ab morgen 22:00");
    expect(later(IDLE, 33)).toBe("Versorgt das Haus, Netzladen erst ab übermorgen 03:00");
    expect(later(EMPTY, 28)).toBe("Netzladen erst ab morgen 22:00");
    expect(later(EMPTY, 33)).toBe("Netzladen erst ab übermorgen 03:00");
  });

  it("11: ohne Kurve das nächste Netzladen einer Strategie", () => {
    expect(head(outlookOf([price()]))).toBe(
      "Nächstes Netzladen: morgen 02:00 · Netzladen nach Preis",
    );
    const now = outlookOf([price([mode(0, 1, "charge")])], battery("charge"));
    expect(head(now)).toBe("Lädt gerade aus dem Netz · Netzladen nach Preis");
    // Liefert eine Strategie eine Kurve, zählt nur sie
    const both = [forecast(IDLE, []), price()];
    expect(head(outlookOf(both))).toBe("Netzladen lohnt sich nicht");
    expect(head(outlookOf([...both].reverse()))).toBe("Netzladen lohnt sich nicht");
  });

  it("12: ohne Strategie, außer die Regelung hält oder pausiert", () => {
    expect(head(outlookOf([]))).toBe("Die Batterie regelt selbst");
    expect(head(outlookOf([], { battery: null }))).toBe("Die Batterie regelt selbst");
    const hold = battery("hold", "core.reason.batteryHoldWhile", { consumer: "Wallbox" });
    expect(head(outlookOf([], hold))).toBe("Speicher halten: Wallbox läuft");
    expect(head(outlookOf([]), { key: "core.reason.gridStale" })).toBe("Kein aktueller Netzwert");
  });

  it("13: sonst die Kurzinfo der Strategie mit Kurve", () => {
    expect(planned(IDLE, [])).toBe("Netzladen lohnt sich nicht");
    // Ein schon vergangener Beginn zählt nicht
    expect(planned({ ...IDLE, nextChargeAt: NOW - H }, [])).toBe("Netzladen lohnt sich nicht");
    expect(head(outlookOf([{ ...forecast(IDLE, []), note: null }]))).toBe("Kein Zeitplan");
    expect(head(outlookOf([{ ...forecast(null, []), state: "failed", note: null }]))).toBe(
      "Ausblick gerade nicht verfügbar",
    );
  });

  it("Zeitumstellung: Uhrzeiten und Tage der Anlage", () => {
    // 24.10.2026, 23:30 in Berlin; in der Nacht wird 3 Uhr zu 2 Uhr
    const now = Date.UTC(2026, 9, 24, 21, 30);
    const at = (hours: number) => now + hours * H;
    const slot = { ...mode(0, 0, "charge"), start: at(3.5), end: at(4) };
    const soc = [0, 24].map((hour) => ({ ts: at(hour), value: 50 }));
    expect(planned({ ...STORAGE, soc }, [slot], now)).toBe(
      "Versorgt das Haus bis 02:00 und lädt dann auf 43 % nach",
    );
    const later = { ...IDLE, soc, nextChargeAt: at(24.25) };
    expect(planned(later, [], now)).toBe("Versorgt das Haus, Netzladen erst ab morgen 22:45");
  });

  it("Englisch", () => {
    expect(headlineOf(outlookOf(), null, envOf("en"))).toBe(
      "Powers the home until 03:00, then charges up to 43 %",
    );
  });
});

describe("valuesOf", () => {
  const values = (storage: OutlookStorage, slots = NIGHT, locale = "de") => {
    const { plan, outlook } = planFor(storage, slots);
    return valuesOf(plan, outlook, envOf(locale)).map(({ label, value }) => `${label} ${value}`);
  };

  it("Netzladen geplant: Energie und Ladeziel, Bedarf und PV", () => {
    expect(values(STORAGE)).toEqual([
      "Netzladen 2,2 kWh",
      "Lädt bis 43 %",
      "Bedarf 12,4 kWh",
      "PV 5,2 kWh",
    ]);
    expect(values(STORAGE, NIGHT, "en").slice(0, 2)).toEqual([
      "Grid charging 2.2 kWh",
      "Charges to 43 %",
    ]);
  });

  it("ohne Netzladen: Halten, Reserve oder Tiefststand", () => {
    const first = (storage: OutlookStorage) => values(storage, []).slice(0, 2);
    expect(first({ ...IDLE, holdMs: 2.5 * H })).toEqual(["Netzladen keins", "Hält 2:30 h"]);
    expect(first(EMPTY)).toEqual(["Netzladen keins", "Reserve ab 04:00"]);
    expect(first({ ...EMPTY, soc: curve([0, 10], [24, 10]) })[1]).toBe("Reserve ab jetzt");
    expect(first(IDLE)).toEqual(["Netzladen keins", "Tiefststand 34 %"]);
    expect(first({ ...IDLE, nextChargeAt: NOW + 28 * H })[0]).toBe("Netzladen nach 24 h");
  });
});

describe("valuesOf: Plan endet vor den 24 h", () => {
  const SHORT = curve([0, 85], [4, 50], [6, 34]);
  const values = (storage: OutlookStorage, slots = NIGHT) => {
    const { plan, outlook } = planFor(storage, slots);
    return valuesOf(plan, outlook, env).map(({ label, value }) => `${label} ${value}`);
  };

  it("Stand am Ende, Bedarf und PV bis dahin; Netzladen und Halten gehen vor", () => {
    const short = { ...IDLE, soc: SHORT };
    expect(values(short, [])).toEqual([
      ...["Netzladen keins", "Um 0 Uhr 34 %", "Bedarf bis 0 Uhr 12,4 kWh", "PV bis 0 Uhr 5,2 kWh"],
    ]);
    const half = { ...short, soc: curve([0, 85], [6.5, 30]) };
    expect(values(half, [])[1]).toBe("Um 00:30 30 %");
    expect(values({ ...half, holdMs: H }, [])[1]).toBe("Hält 1:00 h");
    expect(values({ ...STORAGE, soc: SHORT })[1]).toBe("Lädt bis 43 %");
  });

  it("30 s Abstand durch den Cache zählen nicht als Ende", () => {
    const cached = { ...IDLE, soc: curve([0, 85], [24 - 30 / 3600, 34]) };
    expect(values(cached, []).slice(1, 3)).toEqual(["Tiefststand 34 %", "Bedarf 12,4 kWh"]);
  });
});

describe("Hinweise, Satz ohne Kurve und Name der Strategie", () => {
  const ids = (outlook: AssetOutlook, pause: Reason | null = null) =>
    hintsOf(outlook, pause, env).map(({ id }) => id);

  it("Strategie ohne Kurve davor mit Ladezeiten: Hinweis mit Name und Kurzinfo, Zahl im Fuß", () => {
    const outlook = outlookOf([price(), forecast()]);
    expect(hintsOf(outlook, null, env)).toEqual([
      {
        id: "preceding",
        text: "„Netzladen nach Preis“ geht vor (Netzladen unter 18 ct/kWh bis 60 %). Die Batterie kann mehr laden als hier gezeigt.",
      },
    ]);
    const silent = outlookOf([{ ...price(), note: null }, forecast()]);
    expect(hintsOf(silent, null, env)[0]?.text).toMatch(/^„Netzladen nach Preis“ geht vor\. /);
    expect(sourceText(outlook, env.t)).toBe("2 Strategien aktiv");
    expect(head(outlook)).toBe("Versorgt das Haus bis 03:00 und lädt dann auf 43 % nach");
  });

  it("ohne Ladezeiten bzw. dahinter kein Hinweis, im Fuß die Strategie mit Kurve", () => {
    for (const strategies of [
      [price([]), forecast()],
      [price([mode(1, 2, "hold")]), forecast()],
      [forecast(), price()],
    ]) {
      const outlook = outlookOf(strategies);
      expect(precedingCharge(outlook)).toBeNull();
      expect(ids(outlook)).toEqual([]);
      expect(sourceText(outlook, env.t)).toBe("Netzladen nach Prognose");
      expect(head(outlook)).toBe("Versorgt das Haus bis 03:00 und lädt dann auf 43 % nach");
    }
    expect(precedingCharge(outlookOf([price()]))).toBeNull();
  });

  it("Regelung hält, der Plan nicht: Hinweis, außer sie pausiert", () => {
    const hold = battery("hold", "core.reason.batteryHoldWhile", { consumer: "Wallbox" });
    expect(ids(outlookOf(undefined, hold))).toEqual(["hold"]);
    expect(ids(outlookOf(undefined, hold), { key: "core.reason.gridStale" })).toEqual([]);
    expect(ids(outlookOf([forecast(IDLE, [mode(0, 2, "hold")])], hold))).toEqual([]);
  });

  it("Satz ohne Kurve: keine Strategie, kein Plan; nicht mit Zeitleiste, Halten oder Pause", () => {
    const text = (outlook: AssetOutlook, pause: Reason | null = null) =>
      selfText(outlook, pause, env.t);
    const waiting = forecast(null, []);
    expect(text(outlookOf([]))).toMatch(/^Sie speichert Sonnenstrom/);
    expect(text(outlookOf([waiting]))).toBe(
      "Solange kein Plan da ist, regelt die Batterie selbst.",
    );
    expect(text(outlookOf([price()]))).toBeNull();
    expect(text(outlookOf([waiting], battery("hold")))).toBeNull();
    expect(text(outlookOf([waiting]), { key: "core.reason.gridStale" })).toBeNull();
  });

  it("Name im Fuß ohne Kurve: eine, mehrere oder keine Strategie", () => {
    const source = (...strategies: AssetOutlook["strategies"]) =>
      sourceText(outlookOf(strategies), env.t);
    expect(source(price())).toBe("Netzladen nach Preis");
    expect(source(price(), forecast(null, []))).toBe("2 Strategien aktiv");
    expect(source()).toBe("");
  });
});

describe("planOf, socAt und reserveAt", () => {
  it("erste Strategie mit Kurve, auch hinter einer ohne", () => {
    expect(planOf(outlookOf([price(), forecast()]))?.strategy.id).toBe("forecast");
    expect(planOf(outlookOf([price()]))).toBeNull();
    const old = { ...price() };
    delete old.storage;
    expect(planOf(outlookOf([old]))).toBeNull();
  });

  it("Ladestand zwischen den Punkten linear, außerhalb der Rand; Reserve mit 1 Punkt Spielraum", () => {
    expect(socAt(IDLE, NOW + 8 * H)).toBeCloseTo(59.5);
    expect([socAt(IDLE, NOW - H), socAt(IDLE, NOW + 30 * H)]).toEqual([85, 50]);
    const near = { ...IDLE, soc: curve([0, 50], [5, 11.5], [6, 11], [24, 40]) };
    expect(reserveAt(near)).toBe(NOW + 6 * H);
    expect(reserveAt(near, NOW + 5 * H)).toBeNull();
  });
});
