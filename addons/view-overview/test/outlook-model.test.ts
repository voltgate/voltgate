import type { AssetOutlook, OutlookStrategy } from "@voltgate/sdk/schema";
import { loadViewMessages } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import {
  axisMarks,
  LEARN_MIN_POWER,
  linkKey,
  modeHint,
  nextRun,
  nextRunText,
  slotClass,
  strategyLine,
  switchingText,
  thresholdText,
  timelineLabel,
  type Translate,
} from "../src/outlook-model.js";

const ADDON = process.cwd().endsWith("addons") ? "view-overview" : "addons/view-overview";
const messages = loadViewMessages(ADDON, "view-overview") as Record<string, string>;

/** Übersetzung mit den deutschen Texten der Übersicht und den nötigen Core-Texten */
const CORE: Record<string, string> = {
  "core.control.mode.smart": "Smart",
  "core.control.mode.on": "An",
  "core.control.mode.off": "Aus",
  "strategy-battery.note.on": "An ab {on} % Ladestand",
  "strategy-tariff.name": "Strompreis",
  "strategy-plan.name": "Ladeplan",
};
const t: Translate = (key, params = {}) =>
  (messages[key] ?? CORE[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
    String(params[name] ?? `{${name}}`),
  );
const env = { t, locale: "de", timezone: "Europe/Berlin" };
/** 22.12.2026, 18:00 in Berlin */
const NOW = Date.UTC(2026, 11, 22, 17);

const OUTLOOK: AssetOutlook = {
  ...{ asset: "trockner", function: "consumer", from: NOW, to: NOW + 86_400_000 },
  ...{ switching: "allowed", mode: "smart", manual: null, reason: null },
  threshold: { watts: 1200, need: 1500, sunShare: 80, basis: "nominal" },
  ...{ battery: null, strategies: [] },
};

/** Verbraucher ist aus, Betrachter ist Admin */
const VIEWER = { consumer: { on: false, power: 0, quality: "good" as const }, admin: true };

const strategy = (extra: Partial<OutlookStrategy> = {}): OutlookStrategy => ({
  ...{ key: "strategy-tariff/tariff", addon: "strategy-tariff", id: "tariff" },
  ...{ name: "strategy-tariff.name", state: "none", slots: [], note: null },
  ...extra,
});

describe("outlook-model", () => {
  it("Link nach Rolle", () => {
    expect(t(linkKey(true))).toBe("Einstellungen ändern →");
    expect(t(linkKey(false))).toBe("Zum Gerät →");
  });

  it("Erlaubnis: nichts mit Erlaubnis, ohne nach Rolle, ohne Schaltfunktion „misst nur“", () => {
    expect(switchingText(OUTLOOK, true, t)).toBeNull();
    expect(switchingText({ switching: "not-allowed" }, true, t)).toEqual({
      heading: "Schalten ist nicht erlaubt: voltgate misst nur.",
      text: "Du findest „Schalten erlauben“ in den Einstellungen des Geräts.",
    });
    expect(switchingText({ switching: "not-allowed" }, false, t)?.text).toBe(
      "Nur ein Admin kann das Schalten erlauben.",
    );
    expect(switchingText({ switching: "unsupported" }, false, t)).toEqual({
      heading: "Dieses Gerät misst nur, voltgate kann es nicht schalten.",
      text: "",
    });
  });

  it("Hinweis bei Handschaltung bzw. festem Modus, im Modus Smart keiner", () => {
    expect(modeHint(OUTLOOK, env)).toBeNull();
    expect(modeHint({ ...OUTLOOK, mode: "on" }, env)).toBe("Gerade fest An. Im Modus Smart gilt:");
    expect(modeHint({ ...OUTLOOK, mode: "off" }, env)).toBe(
      "Gerade fest Aus. Im Modus Smart gilt:",
    );
    const until = Date.UTC(2026, 11, 22, 23);
    const manual = { mode: "on" as const, since: NOW, until };
    expect(modeHint({ ...OUTLOOK, manual }, env)).toBe(
      "An (Handschaltung) · zurück zu Smart um 00:00",
    );
    expect(modeHint({ ...OUTLOOK, manual: { ...manual, mode: "off", until: null } }, env)).toBe(
      "Aus (Handschaltung) · bleibt bis zur nächsten Änderung",
    );
  });

  it("Schwelle je Herkunft des Bedarfs, ohne Leistung der Hinweis aufs Lernen", () => {
    const base = { watts: 1200, need: 1500, sunShare: 80 };
    expect(thresholdText({ ...base, basis: "nominal" }, VIEWER, env)).toBe(
      "Schaltet ein ab 1,2 kW Überschuss (Nennleistung 1,5 kW × Sonnenanteil 80 %)",
    );
    expect(thresholdText({ ...base, watts: 320, need: 640, basis: "learned" }, VIEWER, env)).toBe(
      "Schaltet ein ab 320 W Überschuss (gelernte Leistung 640 W × Sonnenanteil 80 %)",
    );
    const charger = { watts: 4140, need: 4140, sunShare: 100, basis: "charger" as const };
    expect(thresholdText(charger, VIEWER, env)).toBe(
      "Schaltet ein ab 4,1 kW Überschuss (Mindestleistung der Wallbox 4,1 kW × Sonnenanteil 100 %)",
    );
    expect(
      thresholdText({ watts: null, need: null, sunShare: 100, basis: null }, VIEWER, env),
    ).toBe(
      "Schaltet ein, sobald genug Überschuss da ist; die Leistung lernt voltgate beim ersten Lauf",
    );
  });

  it("läuft unter der Lerngrenze: Hinweis auf die Nennleistung, je nach Recht", () => {
    const unknown = { watts: null, need: null, sunShare: 100, basis: null };
    const text = (change: object, admin = true) =>
      thresholdText(
        unknown,
        { consumer: { on: true, power: 7, quality: "good", ...change }, admin },
        env,
      );
    expect(text({})).toBe(
      "Braucht weniger als 10 W, das lernt voltgate nicht. Trag die Nennleistung ein, damit Smart schalten kann.",
    );
    expect(text({}, false)).toBe(
      "Braucht weniger als 10 W, das lernt voltgate nicht. Damit Smart schalten kann, muss ein Admin die Nennleistung eintragen.",
    );
    const learning = /lernt voltgate beim ersten Lauf$/;
    for (const change of [
      { on: false },
      { on: null },
      { power: 0 },
      { power: null },
      { power: LEARN_MIN_POWER },
      { quality: "stale" },
    ])
      expect(text(change), JSON.stringify(change)).toMatch(learning);
    expect(thresholdText(unknown, { consumer: undefined, admin: true }, env)).toMatch(learning);
  });

  it("Zeile einer Strategie: Hinweis, nicht verfügbar, kein Zeitplan bzw. nur Zeitleiste", () => {
    expect(strategyLine(strategy(), t)).toBe("Kein Zeitplan");
    expect(strategyLine(strategy({ state: "failed" }), t)).toBe("Ausblick gerade nicht verfügbar");
    const note = { key: "strategy-battery.note.on", params: { on: 90 } };
    expect(strategyLine(strategy({ state: "ok", note }), t)).toBe("An ab 90 % Ladestand");
    const slot = { start: NOW, end: NOW + 900_000, kind: "force-on" as const };
    expect(strategyLine(strategy({ state: "ok", slots: [slot] }), t)).toBeNull();
  });
});

describe("outlook-model: Zeitleiste und nächster Lauf", () => {
  const H = 3_600_000;
  const on = (start: number, end: number) => ({ start, end, kind: "force-on" as const });
  const charge = (start: number, end: number) => ({
    ...{ start, end, kind: "battery-mode" as const, value: "charge" as const },
  });

  it("slotClass nach Art bzw. Speichermodus", () => {
    expect(slotClass(on(0, 1))).toBe("force-on");
    expect(slotClass({ kind: "min-power", value: 1400 })).toBe("min-power");
    expect(slotClass(charge(0, 1))).toBe("charge");
    expect(slotClass({ kind: "battery-mode", value: "hold" })).toBe("hold");
    expect(slotClass({ kind: "battery-mode" })).toBe("normal");
  });

  it("axisMarks: drei volle Stunden im Abstand von 6 h", () => {
    const from = NOW + 20 * 60_000; // 18:20 in Berlin
    expect(axisMarks(from, from + 24 * H, "Europe/Berlin").map((m) => m.label)).toEqual([
      "00:00",
      "06:00",
      "12:00",
    ]);
    // Zone mit halber Stunde Versatz: volle Stunden der Anlage
    expect(axisMarks(from, from + 24 * H, "Asia/Kolkata").map((m) => m.label)).toEqual([
      "04:00",
      "10:00",
      "16:00",
    ]);
  });

  it("nextRun: frühester laufender bzw. kommender Lauf über alle Strategien", () => {
    const tariff = strategy({
      state: "ok",
      slots: [on(NOW - H, NOW - 1), on(NOW + 5 * H, NOW + 6 * H)],
    });
    const plan = strategy({
      ...{ key: "strategy-plan/plan", name: "strategy-plan.name", state: "ok" },
      slots: [{ start: NOW + 2 * H, end: NOW + 3 * H, kind: "min-power", value: 1400 }],
    });
    const hold = strategy({
      state: "ok",
      slots: [{ start: NOW, end: NOW + H, kind: "battery-mode", value: "hold" }],
    });
    expect(nextRun([tariff, plan, hold], NOW)).toEqual({
      slot: plan.slots[0],
      name: "strategy-plan.name",
    });
    expect(nextRun([tariff], NOW)?.slot.start).toBe(NOW + 5 * H);
    expect(nextRun([hold, strategy()], NOW)).toBeNull();
  });

  it("nextRunText: heute, morgen, läuft gerade; beim Speicher Netzladen", () => {
    const name = "strategy-tariff.name";
    // 18:00 → heute 23:15, morgen 02:00
    expect(nextRunText({ slot: on(NOW + 5.25 * H, NOW + 6 * H), name }, NOW, env)).toBe(
      "Nächster Lauf: heute 23:15 · Strompreis",
    );
    expect(nextRunText({ slot: charge(NOW + 8 * H, NOW + 9 * H), name }, NOW, env)).toBe(
      "Nächstes Netzladen: morgen 02:00 · Strompreis",
    );
    expect(nextRunText({ slot: on(NOW - H, NOW + H), name }, NOW, env)).toBe(
      "Läuft gerade · Strompreis",
    );
  });

  it("timelineLabel nennt Art und Zeiten", () => {
    const slots = [on(NOW + 5.25 * H, NOW + 6 * H), charge(NOW + 8 * H, NOW + 9 * H)];
    expect(timelineLabel(strategy({ state: "ok", slots }), env)).toBe(
      "Strompreis: an 23:15–00:00, Netzladen 02:00–03:00",
    );
  });
});
