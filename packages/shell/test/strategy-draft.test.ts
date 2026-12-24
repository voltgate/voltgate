import type { StrategyTarget } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { StrategyDraft } from "../src/pages/devices/strategy-draft.js";

function target(strategy: string, enabled: boolean, config: object): StrategyTarget {
  return {
    ...{ addon: `strategy-${strategy}`, strategy, node: "wallbox", type: "consumer" },
    ...{ enabled, config: config as StrategyTarget["config"], schema: { fields: [] } },
    directive: null,
  };
}

const PLAN = "strategy-plan/plan";
const TARIFF = "strategy-tariff/tariff";

const draft = () =>
  StrategyDraft.from([
    target("plan", true, { energyKwh: 10, deadline: "07:00" }),
    target("tariff", false, { dailyHours: 0 }),
  ]);

describe("StrategyDraft", () => {
  it("ohne Änderung leer; Abweichungen in der Reihenfolge der Strategien", () => {
    const base = draft();
    expect(base.changed()).toEqual([]);
    expect(base.previewBody()).toEqual({ targets: {} });
    const changed = base
      .set(TARIFF, { enabled: true })
      .set(PLAN, { config: { deadline: "07:00", energyKwh: 20 } });
    expect(changed.changed()).toEqual([PLAN, TARIFF]);
    expect(base.changed()).toEqual([]);
  });

  it("Formular mit allen Feldern: Standardwerte zählen wie fehlende Felder", () => {
    const schema = {
      fields: [
        { type: "number", key: "energyKwh", label: "p.e", default: 10 },
        { type: "boolean", key: "mon", label: "p.mon", default: false },
      ],
    } as StrategyTarget["schema"];
    const base = StrategyDraft.from([{ ...target("plan", true, {}), schema }]);
    // Ein Tag an und wieder aus: das Formular liefert danach alle Felder samt Standard
    const touched = base.set(PLAN, { config: { energyKwh: 10, mon: true } });
    expect(touched.changed()).toEqual([PLAN]);
    expect(touched.set(PLAN, { config: { energyKwh: 10, mon: false } }).changed()).toEqual([]);
  });

  it("gleicher Inhalt zählt nicht als Änderung (Reihenfolge, leere Felder)", () => {
    const same = draft().set(PLAN, { config: { deadline: "07:00", energyKwh: 10, power: null } });
    expect(same.changed()).toEqual([]);
    const back = draft().set(TARIFF, { enabled: true }).set(TARIFF, { enabled: false });
    expect(back.changed()).toEqual([]);
    expect(draft().set("weg/x", { enabled: true }).changed()).toEqual([]);
  });

  it("Body der Vorschau nur mit Änderungen, mit ganzem Ziel", () => {
    const changed = draft().set(TARIFF, { config: { dailyHours: 2 } });
    expect(changed.previewBody()).toEqual({
      targets: { [TARIFF]: { enabled: false, config: { dailyHours: 2 } } },
    });
  });

  it("Verwerfen setzt zurück, Speichern übernimmt den Stand des Servers", () => {
    const changed = draft().set(PLAN, { enabled: false }).set(TARIFF, { enabled: true });
    expect(changed.discard().changed()).toEqual([]);
    expect(changed.discard().get(PLAN)?.enabled).toBe(true);
    const saved = changed.markSaved(TARIFF, target("tariff", true, { dailyHours: 0 }));
    expect(saved.changed()).toEqual([PLAN]);
    expect(saved.discard().get(TARIFF)).toEqual({ enabled: true, config: { dailyHours: 0 } });
  });
});
