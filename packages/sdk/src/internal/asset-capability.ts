// Capability eines Geräts (Asset) aus Funktion, Erlaubnis und den Capabilities seiner Verbindung,
// Belegung der Capabilities einer Verbindung, welche Funktionen ein Gerät dort haben kann und welche
// vorgeschlagenen Geräte noch fehlen. Genutzt von Core (abgeleiteter Baum, Prüfung, Befehle), Shell
// (Kacheln „Funktion“, Vorschläge, „unvollständig eingeordnet“) und der Manifestprüfung.
import { SITE_WIDE_CAPABILITIES } from "../schema/site-nodes.js";

/** Funktionen eines Geräts (wie `AssetFunction`, ohne TypeBox) */
export type AssetFn = "grid" | "producer" | "storage" | "consumer" | "measurement" | "service";

export const ASSET_FUNCTIONS: readonly AssetFn[] = [
  "consumer",
  "measurement",
  "producer",
  "storage",
  "grid",
  "service",
];

const METER = "meter.power@1";
const SWITCH = "switch@1";
const CHARGER = "charger@1";
const BATTERY = "battery@1";
/** Belegung eines Dienstes: höchstens einer je Verbindung (keine echte Capability) */
const SERVICE_SLOT = "service";

/** Schalt-Capability eines Verbrauchers: Wallbox vor Schalter */
function switchOf(provides: readonly string[]): string | null {
  if (provides.includes(CHARGER)) return CHARGER;
  return provides.includes(SWITCH) ? SWITCH : null;
}

/**
 * Capability des Knotens im abgeleiteten Baum; `null` ohne passende Capability. Ohne bekannte
 * Capabilities (`provides` = `undefined`, Addon fehlt) gilt die übliche der Funktion.
 */
export function assetCapability(
  fn: AssetFn,
  switchable: boolean,
  provides: readonly string[] | undefined,
): string | null {
  const has = (capability: string) => provides === undefined || provides.includes(capability);
  if (fn === "service") return null;
  if (fn === "storage") return has(BATTERY) ? BATTERY : null;
  if (fn !== "consumer") return has(METER) ? METER : null;
  const control = provides === undefined ? SWITCH : switchOf(provides);
  if (switchable && control) return control;
  return has(METER) ? METER : null;
}

/** Capabilities, die ein Gerät dieser Funktion an seiner Verbindung belegt (unabhängig von der Erlaubnis) */
export function reservedCapabilities(fn: AssetFn, provides: readonly string[]): string[] {
  const present = (list: readonly (string | null)[]) =>
    list.filter((c): c is string => c !== null && provides.includes(c));
  if (fn === "service") return [SERVICE_SLOT];
  if (fn === "storage") return present([BATTERY, "battery.control@1"]);
  if (fn === "consumer") return present([switchOf(provides), METER]);
  return present([METER]);
}

/** Funktion, zu der eine steuernde Capability gehört; `null` für Capabilities ohne Steuerung */
export function controlOwner(capability: string): "consumer" | "storage" | null {
  if ([SWITCH, CHARGER, "charger.phases@1"].includes(capability)) return "consumer";
  return capability === "battery.control@1" ? "storage" : null;
}

/** Kann ein Gerät dieser Funktion die Verbindung überhaupt nutzen? */
export function functionFits(fn: AssetFn, provides: readonly string[]): boolean {
  if (fn === "service") return provides.every((c) => SITE_WIDE_CAPABILITIES.includes(c));
  if (fn === "consumer") return switchOf(provides) !== null || provides.includes(METER);
  return reservedCapabilities(fn, provides).length > 0;
}

/** Grund, warum eine Funktion nicht möglich ist, oder `null` */
export type FunctionProblem = "function-invalid" | "capability-in-use" | "grid-exists";

/**
 * Prüft eine Funktion gegen die Verbindung: `used` sind die Belegungen der anderen Geräte derselben
 * Verbindung, `hasGrid`, ob es schon ein Netz-Gerät gibt
 */
export function functionProblem(
  fn: AssetFn,
  provides: readonly string[],
  used: ReadonlySet<string>,
  hasGrid: boolean,
): FunctionProblem | null {
  if (!functionFits(fn, provides)) return "function-invalid";
  if (fn === "service" && used.size > 0) return "capability-in-use";
  if (reservedCapabilities(fn, provides).some((c) => used.has(c))) return "capability-in-use";
  return fn === "grid" && hasGrid ? "grid-exists" : null;
}

/** Funktionen, die ein weiteres Gerät an dieser Verbindung haben kann */
export function allowedFunctions(
  provides: readonly string[],
  used: ReadonlySet<string>,
  hasGrid: boolean,
): Set<AssetFn> {
  return new Set(ASSET_FUNCTIONS.filter((fn) => !functionProblem(fn, provides, used, hasGrid)));
}

/** Belegungen der übrigen Geräte einer Verbindung */
export function usedCapabilities(
  others: readonly { function: AssetFn }[],
  provides: readonly string[],
): Set<string> {
  return new Set(others.flatMap((asset) => reservedCapabilities(asset.function, provides)));
}

/** Funktionen (außer Dienst), die ein weiteres Gerät an der Verbindung noch haben kann */
export function openFunctions(
  provides: readonly string[],
  own: readonly { function: AssetFn }[],
  hasGrid: boolean,
): AssetFn[] {
  const allowed = allowedFunctions(provides, usedCapabilities(own, provides), hasGrid);
  return ASSET_FUNCTIONS.filter((fn) => fn !== "service" && allowed.has(fn));
}

/**
 * Vorgeschlagene Funktionen (`devices[].assets`), die an der Verbindung fehlen und – nacheinander
 * belegt – noch frei sind, in der Reihenfolge von `suggested`. `own` sind die Geräte der Verbindung
 * (im Formular samt seiner Blöcke), `hasGrid`, ob es in der Anlage schon ein Netz gibt.
 */
export function missingSuggested(
  suggested: readonly AssetFn[],
  provides: readonly string[],
  own: readonly { function: AssetFn }[],
  hasGrid: boolean,
): AssetFn[] {
  const taken = [...own];
  let grid = hasGrid;
  const missing: AssetFn[] = [];
  for (const fn of suggested) {
    if (own.some((asset) => asset.function === fn)) continue;
    if (functionProblem(fn, provides, usedCapabilities(taken, provides), grid) !== null) continue;
    missing.push(fn);
    taken.push({ function: fn });
    grid ||= fn === "grid";
  }
  return missing;
}

/** „Schalten erlauben“ gibt es nur für Verbraucher mit Schalter bzw. Wallbox; Speicher dürfen immer */
export function hasSwitchOption(fn: AssetFn, provides: readonly string[]): boolean {
  return fn === "consumer" && switchOf(provides) !== null;
}

/**
 * Gespeicherter Wert von `switchable`: Speicher immer `true`, Verbraucher nach Wunsch, wo es die
 * Verbindung erlaubt (ohne bekannte Capabilities bleibt der Wunsch), alle anderen `false`
 */
export function storedSwitchable(
  fn: AssetFn,
  wanted: boolean,
  provides: readonly string[] | undefined,
): boolean {
  if (fn === "storage") return true;
  if (provides === undefined) return fn === "consumer" && wanted;
  return wanted && hasSwitchOption(fn, provides);
}

/** Folgen weniger Capabilities an einer Verbindung für ihre Geräte */
export interface CapabilityLoss {
  /** Verbraucher mit Erlaubnis, deren Schalt-Capability wegfällt oder wechselt */
  revoke: string[];
  /** Geräte (außer Diensten), deren Funktion nicht mehr zur Verbindung passt */
  invalid: string[];
}

/**
 * Vergleicht die Capabilities einer Verbindung vor und nach einem neuen Test; mehr Capabilities
 * ändern nichts. Genutzt vom Core (Prüfung beim Speichern) und der Shell (Warnung vorher).
 */
export function capabilityLoss(
  assets: readonly { id: string; function: AssetFn; switchable: boolean }[],
  before: readonly string[],
  after: readonly string[],
): CapabilityLoss {
  const invalid = assets
    .filter((asset) => asset.function !== "service" && !functionFits(asset.function, after))
    .map((asset) => asset.id);
  const revoke = assets
    .filter((asset) => asset.function === "consumer" && asset.switchable)
    .filter((asset) => !invalid.includes(asset.id) && switchOf(before) !== switchOf(after))
    .map((asset) => asset.id);
  return { revoke, invalid };
}
