// Hilfen für Verbraucher im Gerätedetail (Modi, Begründung, Formularwerte)
import { consumerSettingsSchema } from "@voltgate/sdk/internal";
import type { AppliedDirective, ConsumerStatus } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import {
  directiveText,
  formValues,
  manualText,
  modeOptions,
  reasonText,
  switchOnThreshold,
} from "../src/pages/devices/consumer-model.js";

const status = (id: string, extra: Partial<ConsumerStatus> = {}): ConsumerStatus => ({
  id,
  name: id,
  kind: "switch",
  device: id,
  priority: 1,
  mode: "smart",
  on: false,
  power: 0,
  quality: "good",
  current: null,
  learnedPower: null,
  sessionEnergy: 0,
  reason: null,
  reachable: true,
  manual: null,
  circuits: [],
  directive: null,
  ...extra,
});

describe("consumer-model", () => {
  it("übersetzt Begründung und Modi", () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;
    const reason = { key: "core.reason.onDelay", params: { seconds: 30 } };
    expect(reasonText(status("a", { reason }), t)).toBe('core.reason.onDelay:{"seconds":30}');
    expect(reasonText(status("a"), t)).toBe("–");
    // Knöpfe ⏻ und ☀ wie in der Übersicht; „Aus“ ist kein eigener Knopf
    expect(modeOptions(t)).toEqual([
      { value: "on", icon: "power", label: "core.control.mode.on" },
      { value: "smart", icon: "sun", label: "core.control.mode.smart" },
    ]);
  });

  it("wählt Felder je Art und rechnet die Einschaltschwelle", () => {
    const keys = (kind: ConsumerStatus["kind"]) =>
      consumerSettingsSchema(kind).fields.map((f) => f.key);
    expect(keys("switch")).toContain("nominalPower");
    expect(keys("switch")).not.toContain("maxPower");
    expect(keys("charger")).not.toContain("nominalPower");
    expect(keys("switch")).not.toContain("phaseSwitch");
    expect(keys("charger")).toContain("phaseSwitch");
    const onManual = (kind: ConsumerStatus["kind"]) =>
      consumerSettingsSchema(kind).fields.find((f) => f.key === "onManual");
    expect(onManual("charger")).toMatchObject({ default: "keep" });
    expect(onManual("switch")).toMatchObject({ default: "expire" });
    expect(switchOnThreshold({ nominalPower: 1800, sunShare: 80 }, null)).toBe(1440);
    expect(switchOnThreshold({ sunShare: 50 }, 1000)).toBe(500);
    expect(switchOnThreshold({}, null)).toBeNull();
  });

  it("sicherer Zustand: Wallbox nur „Aus“ und „Halten“, Schaltgerät alle drei", () => {
    const options = (kind: ConsumerStatus["kind"]) => {
      const field = consumerSettingsSchema(kind).fields.find((f) => f.key === "safeState");
      return field?.type === "select" ? field.options.map((option) => option.value) : [];
    };
    expect(options("charger")).toEqual(["off", "hold"]);
    expect(options("switch")).toEqual(["off", "on", "hold"]);
  });

  it("beschreibt die Handschaltung mit Ablauf bzw. ohne Ende", () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;
    const until = new Date(2026, 5, 22, 0, 0).getTime();
    const expiring = status("a", { manual: { mode: "on", since: 0, until } });
    expect(manualText(expiring, t, "de")).toBe(
      'shell.devices.consumer.manualUntil:{"state":"shell.devices.consumer.on","mode":"core.control.mode.smart","time":"00:00"}',
    );
    const kept = status("a", { manual: { mode: "off", since: 0, until: null } });
    expect(manualText(kept, t, "de")).toBe(
      'shell.devices.consumer.manualKeep:{"state":"shell.devices.consumer.off"}',
    );
    expect(manualText(status("a"), t, "de")).toBeNull();
  });

  it("nennt die wirksame Vorgabe mit Strategie und Ablauf", () => {
    const t = (key: string, params?: Record<string, string | number>) =>
      params ? `${key}:${JSON.stringify(params)}` : key;
    const until = new Date(2026, 5, 22, 13, 15).getTime();
    const directive: AppliedDirective = {
      ...{ target: "a", kind: "force-on", until, reason: { key: "x.reason" } },
      ...{ addon: "strategy-tariff", strategy: "tariff", name: "strategy-tariff.strategy.name" },
    };
    expect(directiveText(status("a", { directive }), t, "de")).toBe(
      'shell.devices.consumer.directive:{"strategy":"strategy-tariff.strategy.name","time":"13:15"}',
    );
    expect(directiveText(status("a"), t, "de")).toBeNull();
  });

  it("formValues: nur Felder der Art, onManual mit dem Default der Art", () => {
    const all = { nominalPower: 1000, phaseSwitch: "auto", phaseSwitchDelay: 300, minPower: 1400 };
    expect(formValues("switch", all)).toEqual({ onManual: "expire", nominalPower: 1000 });
    expect(formValues("charger", { ...all, onManual: "revert" })).toEqual({
      ...{ onManual: "revert", phaseSwitch: "auto", phaseSwitchDelay: 300, minPower: 1400 },
    });
  });
});
