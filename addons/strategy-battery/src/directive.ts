// Gemeinsame Konstanten und Lesehilfen der Strategien und ihres Ausblicks
import type { SettingValues } from "@voltgate/sdk/worker";

/** Vorgaben gelten eine Minute; jeder Zyklus erneuert sie */
export const DIRECTIVE_TTL_MS = 60_000;
/** Ziel-Ladestand von „Netzladen nach Preis“ ohne Angabe [%] */
export const TARGET_SOC_DEFAULT = 80;

export function numberOf(value: SettingValues[string] | undefined): number | null {
  return typeof value === "number" ? value : null;
}

export function stringOf(value: SettingValues[string] | undefined): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}
