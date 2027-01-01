// Core-Capabilities (Version 1); Vorzeichen und Bedeutung siehe docs/capabilities.md
import type { CapabilityDef, DatapointDef, Unit } from "./capabilities.js";
import { WEATHER_CONDITIONS } from "./site-nodes.js";

function dp(key: string, type: DatapointDef["type"], extra: Partial<DatapointDef> = {}) {
  return { key, type, label: `core.datapoint.${key}`, ...extra } satisfies DatapointDef;
}

function num(key: string, unit: Unit, extra: Partial<DatapointDef> = {}) {
  return dp(key, "number", { unit, ...extra });
}

function command(name: string, arg: DatapointDef, confirms: string) {
  return { name, label: `core.command.${name}`, args: [arg], confirms: { [confirms]: arg.key } };
}

function capability(id: string, datapoints: DatapointDef[], commands?: CapabilityDef["commands"]) {
  return {
    id,
    name: `core.capability.${id}`,
    datapoints,
    ...(commands ? { commands } : {}),
  } satisfies CapabilityDef;
}

const CHARGER_STATUS = ["idle", "connected", "charging", "complete", "error"];
const BATTERY_MODES = ["normal", "hold", "charge"];

export const CORE_CAPABILITIES: readonly CapabilityDef[] = [
  capability("meter.power@1", [
    num("power", "W"),
    num("energyImport", "Wh", { min: 0 }),
    num("energyExport", "Wh", { min: 0, optional: true }),
    dp("currents", "list", { unit: "A", item: "number", optional: true }),
  ]),
  capability("switch@1", [dp("on", "boolean")], [command("set", dp("on", "boolean"), "on")]),
  capability(
    "charger@1",
    [
      dp("status", "enum", { values: CHARGER_STATUS }),
      dp("enabled", "boolean"),
      num("current", "A", { min: 0 }),
      num("minCurrent", "A", { min: 0 }),
      num("maxCurrent", "A", { min: 0 }),
    ],
    [
      command("enable", dp("enabled", "boolean"), "enabled"),
      command("setCurrent", num("current", "A", { min: 0 }), "current"),
    ],
  ),
  capability(
    "charger.phases@1",
    [dp("phases", "integer", { values: [1, 3] })],
    [command("setPhases", dp("phases", "integer", { values: [1, 3] }), "phases")],
  ),
  capability("battery@1", [
    num("soc", "%", { min: 0, max: 100 }),
    num("power", "W"),
    num("capacity", "Wh", { min: 0, optional: true }),
    num("reserveSoc", "%", { min: 0, max: 100, optional: true }),
    // Phasen des Netzanschlusses; nur melden, wenn sie sicher bekannt sind
    dp("phases", "integer", { values: [1, 3], optional: true }),
  ]),
  capability(
    "battery.control@1",
    [dp("mode", "enum", { values: BATTERY_MODES })],
    [command("setMode", dp("mode", "enum", { values: BATTERY_MODES }), "mode")],
  ),
  capability("tariff.prices@1", [
    dp("slots", "slots", { unit: "ct/kWh", slotKey: "price" }),
    dp("currency", "string"),
  ]),
  capability("forecast.pv@1", [
    dp("slots", "slots", { unit: "W", slotKey: "power" }),
    num("remainingToday", "Wh", { min: 0 }),
  ]),
  // Wetter am Standort; `source`/`sourceUrl` tragen die Quellenangabe für die Anzeige
  capability("weather@1", [
    num("temperature", "°C"),
    dp("condition", "enum", { values: [...WEATHER_CONDITIONS], optional: true }),
    num("cloudCover", "%", { min: 0, max: 100 }),
    dp("isDay", "boolean"),
    dp("source", "string", { optional: true }),
    dp("sourceUrl", "string", { optional: true }),
  ]),
];
