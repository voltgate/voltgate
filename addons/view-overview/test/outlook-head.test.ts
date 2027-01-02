import type { AssetOutlook, ConsumerStatus, LiveNode } from "@voltgate/sdk/schema";
import { loadViewMessages } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { headOf, isStorageStale, type HeadInput } from "../src/outlook-head.js";
import type { Translate } from "../src/outlook-model.js";
import { forecast, mode, outlookOf, STORAGE } from "./outlook-fixtures.js";

const ADDON = process.cwd().endsWith("addons") ? "view-overview" : "addons/view-overview";
const CORE: Record<string, string> = {
  "core.control.mode.smart": "Smart",
  "core.control.mode.on": "An",
  "core.control.mode.off": "Aus",
};
const translator = (locale: string): Translate => {
  const messages = loadViewMessages(ADDON, "view-overview", locale) as Record<string, string>;
  return (key, params = {}) =>
    (messages[key] ?? CORE[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) =>
      String(params[name]),
    );
};
const env = { t: translator("de"), locale: "de" };

/** Mit Kurve, damit die Leistung im Kopf steht */
const OUTLOOK: AssetOutlook = { ...outlookOf(), battery: null };
const node = (power: number | null, extra: Partial<LiveNode> = {}): LiveNode => ({
  ...{ id: "speicher", type: "storage", name: "Speicher", parent: "grid" },
  ...{ power, soc: 85, quality: "good" },
  ...extra,
});
const storage = (extra: Partial<HeadInput> = {}): HeadInput => ({
  ...{ outlook: OUTLOOK, asset: { function: "storage" }, node: node(317) },
  ...{ room: "Werkstatt", pause: null },
  ...extra,
});
const consumer = (extra: Partial<AssetOutlook> = {}, power: number | null = 1200): HeadInput => ({
  outlook: { ...OUTLOOK, asset: "trockner", function: "consumer", mode: "smart", ...extra },
  asset: { function: "consumer" },
  consumer: { power, quality: "good" } as ConsumerStatus,
  ...{ room: "Waschküche", pause: null },
});

describe("outlook-head: Speicher", () => {
  it("entlädt, lädt und ruht mit Raum; Pille „Eigenverbrauch“", () => {
    expect(headOf(storage(), env)).toEqual({
      sub: "Werkstatt · entlädt mit 317 W",
      pill: { text: "Eigenverbrauch", variant: "success" },
    });
    expect(headOf(storage({ node: node(-4000) }), env).sub).toBe("Werkstatt · lädt mit 4,0 kW");
    expect(headOf(storage({ node: node(0.4) }), env).sub).toBe("Werkstatt · ruht");
  });

  it("Modus der Regelung als Pille, pausiert sticht ihn", () => {
    const mode = (battery: "charge" | "hold" | "normal") =>
      ({ ...OUTLOOK, battery: { mode: battery, reason: { key: "x" } } }) as const;
    const pill = (input: HeadInput) => headOf(input, env).pill?.text;
    expect(pill(storage({ outlook: mode("charge") }))).toBe("Netzladen");
    expect(pill(storage({ outlook: mode("hold") }))).toBe("Halten");
    expect(pill(storage({ outlook: mode("normal") }))).toBe("Eigenverbrauch");
    const pause = { key: "core.reason.gridStale" };
    expect(headOf(storage({ pause }), env).pill).toEqual({ text: "Pausiert", variant: "warning" });
  });

  it("lädt der Plan gerade, steht der Ladestand in der Unterzeile, sonst nicht", () => {
    const now = { ...outlookOf([forecast(STORAGE, [mode(0, 1, "charge")])]) };
    const charging = storage({ outlook: now, node: node(-4000, { soc: 34.4 }) });
    expect(headOf(charging, env).sub).toBe("Werkstatt · 34 %, lädt mit 4,0 kW");
    expect(headOf({ ...charging, node: node(-4000, { soc: null }) }, env).sub).toBe(
      "Werkstatt · lädt mit 4,0 kW",
    );
    expect(headOf({ ...charging, outlook: outlookOf() }, env).sub).toBe(
      "Werkstatt · lädt mit 4,0 kW",
    );
  });

  it("ohne Kurve nur der Raum, weil Ladestand und Leistung im Inhalt stehen", () => {
    expect(headOf(storage({ outlook: outlookOf([]) }), env).sub).toBe("Werkstatt");
    expect(headOf(storage({ outlook: outlookOf([]), room: "" }), env).sub).toBe("");
  });

  it("veraltet: nur der Raum und die Pille „Veraltet“, auch ohne Erlaubnis", () => {
    const stale = storage({ node: node(317, { quality: "stale" }) });
    expect(headOf(stale, env)).toEqual({
      sub: "Werkstatt",
      pill: { text: "Veraltet", variant: "warning" },
    });
    expect(isStorageStale(stale)).toBe(true);
    const locked = { ...OUTLOOK, switching: "not-allowed" as const };
    expect(headOf({ ...stale, outlook: locked }, env).pill?.text).toBe("Veraltet");
  });

  it("ohne Schaltfunktion „Nur messen“, ohne Live-Wert nur der Raum, ohne Raum nur die Leistung", () => {
    const locked = { ...OUTLOOK, switching: "unsupported" as const };
    expect(headOf(storage({ outlook: locked }), env).pill).toEqual({
      ...{ text: "Nur messen", variant: "neutral" },
    });
    const unknown = storage({ node: undefined });
    expect(headOf(unknown, env)).toMatchObject({
      ...{ sub: "Werkstatt", pill: { text: "Eigenverbrauch" } },
    });
    expect(headOf(storage({ room: "" }), env).sub).toBe("entlädt mit 317 W");
  });

  it("keine Pille, solange der Ausblick lädt; Englisch", () => {
    expect(headOf(storage({ outlook: null }), env)).toEqual({
      ...{ sub: "Werkstatt · entlädt mit 317 W", pill: null },
    });
    expect(headOf(storage(), { t: translator("en"), locale: "en" })).toMatchObject({
      ...{ sub: "Werkstatt · discharging at 317 W", pill: { text: "Self-consumption" } },
    });
  });
});

describe("outlook-head: Verbraucher", () => {
  it("Modus und Leistung: Smart, An, Aus; ohne Raum bzw. Messwert fehlt der Teil", () => {
    expect(headOf(consumer(), env)).toEqual({
      sub: "Waschküche · 1,2 kW",
      pill: { text: "Smart", variant: "smart" },
    });
    expect(headOf(consumer({ mode: "on" }), env).pill).toEqual({ text: "An", variant: "success" });
    expect(headOf(consumer({ mode: "off" }), env).pill).toEqual({
      ...{ text: "Aus", variant: "neutral" },
    });
    expect(headOf({ ...consumer(), room: "" }, env).sub).toBe("1,2 kW");
    expect(headOf(consumer({}, null), env).sub).toBe("Waschküche");
    expect(headOf({ ...consumer(), consumer: undefined, room: "" }, env).sub).toBe("");
  });

  it("Zähler ohne Regelung: Leistung aus den Live-Werten, nur bei guter Qualität", () => {
    const meter = { ...consumer(), consumer: undefined, node: node(430, { type: "consumer" }) };
    expect(headOf(meter, env).sub).toBe("Waschküche · 430 W");
    const stale = { ...meter, node: node(430, { quality: "error" }) };
    expect(headOf(stale, env).sub).toBe("Waschküche");
  });

  it("Handschaltung und fehlende Erlaubnis; eine Pause der Regelung ändert nichts", () => {
    const manual = { mode: "on" as const, since: 0, until: null };
    expect(headOf(consumer({ manual }), env).pill).toEqual({
      ...{ text: "An (Handschaltung)", variant: "success" },
    });
    expect(headOf(consumer({ switching: "not-allowed" }), env).pill?.text).toBe("Nur messen");
    const paused = { ...consumer(), pause: { key: "core.reason.gridStale" } };
    expect(headOf(paused, env).pill?.text).toBe("Smart");
  });
});
