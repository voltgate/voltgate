import type { BatteryDecision, Decision, SiteNode } from "@voltgate/sdk/schema";
import { describe, expect, it } from "vitest";
import { paramsOf, type ControlConsumer } from "../../src/control/consumers.js";
import { CommandPreview } from "../../src/control/preview.js";
import type { ProcessImage, Reading } from "../../src/control/process-image.js";
import { createLogger } from "../../src/logger.js";

const nodeOf = (id: string, type: SiteNode["type"], capability?: string): SiteNode => ({
  ...{ id, type, name: id, parent: "netz", device: `${id}-dev`, settings: {} },
  ...(capability && { capability }),
});

const consumerOf = (id: string, kind: "switch" | "charger"): ControlConsumer => ({
  node: nodeOf(id, "consumer", kind === "switch" ? "switch@1" : "charger@1"),
  ...{ kind, mode: "smart", baseMode: "smart", manual: null, priority: 1 },
  params: paramsOf({}, kind),
});

const PLUG = consumerOf("plug", "switch");
const WALLBOX = consumerOf("wallbox", "charger");
const ESS = nodeOf("ess", "storage");
const AKKU = nodeOf("akku", "storage");

/** Abbild aus `<knoten>/<capability>/<schlüssel>` → Wert (Qualität `good`) */
function image(values: Record<string, unknown>, ts = 0): ProcessImage {
  const nodes = new Map<string, Map<string, Reading>>();
  for (const [path, value] of Object.entries(values)) {
    const [node = "", ...rest] = path.split("/");
    const readings = nodes.get(node) ?? new Map<string, Reading>();
    readings.set(rest.join("/"), { value, quality: "good", ts });
    nodes.set(node, readings);
  }
  return { ts, nodes };
}

const decision = (consumer: string, action: "on" | "off", extra: Partial<Decision> = {}) => ({
  ...{ consumer, action, changed: false, reason: { key: "core.reason.surplus" } },
  ...extra,
});

function preview(held: string[] = []) {
  const lines: string[] = [];
  const logger = createLogger({
    level: "info",
    sink: { out: (l) => void lines.push(l), err: (l) => void lines.push(l) },
  });
  const p = new CommandPreview(logger, (consumer) => held.includes(consumer));
  return { preview: p, lines };
}

describe("CommandPreview: Verbraucher", () => {
  it("Schalter: nur bei abweichendem gemeldetem Zustand, unbekannt = senden", () => {
    const { preview: p, lines } = preview();
    p.consumers([decision("plug", "on")], [PLUG], image({ "plug/switch@1/on": true }));
    expect(lines).toEqual([]);
    p.consumers([decision("plug", "on")], [PLUG], image({ "plug/switch@1/on": false }));
    expect(lines).toEqual([
      'level=info msg="command skipped" consumer=plug device=plug-dev capability=switch@1 name=set on=true source=control dryRun=true',
    ]);
    const unknown = preview();
    unknown.preview.consumers([decision("plug", "off")], [PLUG], image({}));
    expect(unknown.lines[0]).toMatch(/name=set on=false/);
  });

  it("gleiche Folge im nächsten Zyklus: keine zweite Zeile; geänderte Folge: neue Zeile", () => {
    const { preview: p, lines } = preview();
    const off = image({ "plug/switch@1/on": false });
    p.consumers([decision("plug", "on")], [PLUG], off);
    p.consumers([decision("plug", "on")], [PLUG], off);
    expect(lines).toHaveLength(1);
    // Zustand passt: Merker zurück, die nächste Abweichung erscheint wieder
    p.consumers([decision("plug", "off")], [PLUG], off);
    p.consumers([decision("plug", "on")], [PLUG], off);
    expect(lines).toHaveLength(2);
  });

  it("Wallbox: Strom und Freigabe gegen die Messwerte", () => {
    const { preview: p, lines } = preview();
    const paused = image({ "wallbox/charger@1/enabled": false, "wallbox/charger@1/current": 6 });
    p.consumers([decision("wallbox", "on", { value: 10 })], [WALLBOX], paused);
    expect(lines.map((l) => l.replace(/.*name=/, ""))).toEqual([
      "setCurrent current=10 source=control dryRun=true",
      "enable enabled=true source=control dryRun=true",
    ]);
    // Nur der Strom ändert sich: neue Folge, beide Befehle erneut
    p.consumers([decision("wallbox", "on", { value: 11 })], [WALLBOX], paused);
    expect(lines).toHaveLength(4);
    expect(lines[2]).toMatch(/consumer=wallbox device=wallbox-dev .*current=11/);
  });

  it("Wallbox: Phasenwechsel ohne Wartezeiten (enable + setPhases)", () => {
    const { preview: p, lines } = preview();
    const charging = image({
      "wallbox/charger@1/enabled": true,
      "wallbox/charger@1/current": 6,
      "wallbox/charger.phases@1/phases": 3,
    });
    p.consumers([decision("wallbox", "on", { value: 13, phases: 1 })], [WALLBOX], charging);
    expect(lines.map((l) => l.replace(/.*name=(\S+ \S+).*/, "$1"))).toEqual([
      "enable enabled=false",
      "setPhases phases=1",
    ]);
  });

  it("gesperrter Verbraucher (Modus, Handschaltung): keine Zeile", () => {
    const { preview: p, lines } = preview(["plug"]);
    p.consumers([decision("plug", "on")], [PLUG], image({ "plug/switch@1/on": false }));
    expect(lines).toEqual([]);
  });

  it("reset vergisst die Merker", () => {
    const { preview: p, lines } = preview();
    const off = image({ "plug/switch@1/on": false });
    p.consumers([decision("plug", "on")], [PLUG], off);
    p.reset();
    p.consumers([decision("plug", "on")], [PLUG], off);
    expect(lines).toHaveLength(2);
  });
});

describe("CommandPreview: Speicher", () => {
  const battery = (storage: string, mode: BatteryDecision["mode"]): BatteryDecision => ({
    ...{ storage, mode, changed: false, reason: { key: "core.reason.batteryNormal" } },
  });

  it("geführter Speicher: Modus der Vorgabe gegen den gemeldeten Modus", () => {
    const { preview: p, lines } = preview();
    p.batteries([battery("ess", "hold")], [ESS], image({ "ess/battery.control@1/mode": "hold" }));
    expect(lines).toEqual([]);
    p.batteries([battery("ess", "hold")], [ESS], image({ "ess/battery.control@1/mode": "normal" }));
    expect(lines).toEqual([
      'level=info msg="command skipped" storage=ess device=ess-dev capability=battery.control@1 name=setMode mode=hold source=control dryRun=true',
    ]);
  });

  it("nicht geführter Speicher mit Modus ≠ normal; only schränkt ein", () => {
    const { preview: p, lines } = preview();
    const modes = image({
      "ess/battery.control@1/mode": "charge",
      "akku/battery.control@1/mode": "hold",
    });
    p.normalize([ESS, AKKU], modes, new Set(["ess"]));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/storage=ess device=ess-dev .*name=setMode mode=normal/);
    p.normalize([ESS, AKKU], modes);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/storage=akku .*mode=normal/);
    // Wieder normal: Merker zurück
    p.normalize([ESS], image({ "ess/battery.control@1/mode": "normal" }));
    p.normalize([ESS], modes);
    expect(lines).toHaveLength(3);
  });
});
