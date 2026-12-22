// Modell des Dialogs „Gerät hinzufügen“ ohne DOM: Schritte (Gerät → Verbindung → Einordnen),
// Übernahme eines Fundes, Hersteller aus den installierten Gerätetypen, Startblöcke und Namen im
// Formular „Einordnen“, Fehler je Block
import { detectedWords, functionFits, resolveSettings, type AssetFn } from "@voltgate/sdk/internal";
import type {
  DeviceCreateBody,
  DeviceTestResult,
  DeviceTypeInfo,
  DiscoveryEntry,
} from "@voltgate/sdk/schema";

export type AddStep = 0 | 1 | 2;

/** Gewählter Typ mit Vorbelegung (Defaults des Typs, dazu die Werte eines Fundes) */
export interface Choice {
  type: DeviceTypeInfo;
  name: string;
  values: Record<string, unknown>;
  /** Adresse des Fundes für den Kopf in Schritt 3 */
  host?: string;
  /** Erfolgreicher Test der aktuellen Werte (beim Zurückgehen aus Schritt 3) */
  result?: DeviceTestResult;
}

/** Geprüfte Verbindung aus Schritt 2 */
export interface Draft {
  body: DeviceCreateBody;
  /** Erkannt beim Test, sonst die des Typs */
  provides: string[];
  /** Modell aus dem Test */
  model?: string;
  result: DeviceTestResult;
  host?: string;
}

/** Felder des Bodys aus einem Testergebnis: erkannte Capabilities, Modell und Kennung, nur genannte */
type Detected = Pick<DeviceCreateBody, "provides" | "model" | "identity">;

function detectedFields({ provides, model, identity }: DeviceTestResult): Detected {
  return {
    ...(provides ? { provides } : {}),
    ...(model ? { model } : {}),
    ...(identity ? { identity } : {}),
  };
}

/**
 * Entwurf aus einem erfolgreichen Test: `provides`, `model` und `identity` aus dem Ergebnis (ohne
 * `provides` die des Typs); der Body trägt sie nur, wenn das Ergebnis sie nennt
 */
export function draftOf(
  base: Omit<DeviceCreateBody, keyof Detected>,
  type: DeviceTypeInfo,
  result: DeviceTestResult,
  host?: string,
): Draft {
  const body = { ...base, ...detectedFields(result) };
  return { body, provides: result.provides ?? type.provides, model: result.model, result, host };
}

/** „schalten und messen“ aus Core-Capabilities; fremde entfallen, ohne Wörter leer */
export function abilityList(
  provides: readonly string[],
  translate: Translate,
  locale: string,
): string {
  const words = detectedWords(provides).map((key) => translate(key));
  return words.length === 0
    ? ""
    : new Intl.ListFormat(locale, { type: "conjunction" }).format(words);
}

/** „Erkannt: schalten und messen“, ohne Wörter leer */
export function detectedLine(
  provides: readonly string[],
  translate: Translate,
  locale: string,
): string {
  const list = abilityList(provides, translate, locale);
  return list ? translate("shell.devices.detectedLine", { list }) : "";
}

/** Erkannte Capabilities, Modell und Kennung aus einem erfolgreichen Test, für den Body von PUT */
export function detectedOf(result: DeviceTestResult | undefined): Detected {
  if (nextAction(result) === "test" || !result) return {};
  return detectedFields(result);
}

export interface AddState {
  step: AddStep;
  choice?: Choice;
  draft?: Draft;
}

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/**
 * Typ wählen; das Formular zeigt die Defaults des Typs, ein Fund liefert Name, Config und Adresse
 * (seine Werte gehen vor)
 */
export function choiceOf(
  type: DeviceTypeInfo,
  translate: Translate,
  entry?: DiscoveryEntry,
): Choice {
  const defaults = resolveSettings(type.config, {});
  if (!entry) return { type, name: translate(type.name), values: defaults };
  return { type, name: entry.name, values: { ...defaults, ...entry.config }, host: entry.host };
}

export function pick(choice: Choice): AddState {
  return { step: 1, choice };
}

/** Schritt 2 ist erst nach einem erfolgreichen Test fertig */
export function connect(state: AddState, draft: Draft): AddState {
  if (!state.choice || !draft.result.ok) return state;
  return { step: 2, choice: state.choice, draft };
}

/** Einen Schritt zurück; aus Schritt 3 bleiben Name, Werte und Test der Verbindung erhalten */
export function back(state: AddState): AddState {
  if (state.step === 2 && state.choice && state.draft) {
    const { body, result } = state.draft;
    const choice = { ...state.choice, name: body.name, values: body.config, result };
    return { step: 1, choice };
  }
  return { step: 0 };
}

/** „Weiter“ in Schritt 2: erst testen, mit erfolgreichem Test weiter */
export function nextAction(result: DeviceTestResult | undefined): "test" | "next" {
  return result?.ok === true ? "next" : "test";
}

/** Gerätetypen eines installierten Addons (Liste „Hersteller“) */
export interface Maker {
  addon: string;
  name: string;
  types: DeviceTypeInfo[];
  /** Typnamen, durch Komma getrennt */
  summary: string;
  icon: string;
}

/** Hersteller nach Name; `addonName` liefert den übersetzten Namen des Addons */
export function makersOf(
  types: readonly DeviceTypeInfo[],
  addonName: (addon: string) => string,
  translate: Translate,
): Maker[] {
  const byAddon = new Map<string, DeviceTypeInfo[]>();
  for (const type of types) byAddon.set(type.addon, [...(byAddon.get(type.addon) ?? []), type]);
  const makers = [...byAddon].map(([addon, list]) => ({
    ...{ addon, name: addonName(addon), types: list },
    ...{ summary: list.map((type) => translate(type.name)).join(", "), icon: makerIcon(list) },
  }));
  return makers.sort((a, b) => a.name.localeCompare(b.name));
}

/** Symbol nach dem, was die Typen können: Wallbox, Speicher, Schalter, Zähler, sonst Dienst */
const MAKER_ICONS: [string, string][] = [
  ["charger@1", "car"],
  ["battery@1", "battery"],
  ["switch@1", "plug"],
  ["meter.power@1", "gauge"],
];

export function makerIcon(types: readonly DeviceTypeInfo[]): string {
  const provides = new Set(types.flatMap((type) => type.provides));
  return MAKER_ICONS.find(([capability]) => provides.has(capability))?.[1] ?? "tag";
}

/** Höchstlänge eines Gerätenamens (wie `AssetBody.name`) */
const MAX_NAME = 80;

/**
 * Verbindung nur mit anlagenweiten Capabilities (Tarif, PV-Prognose, Wetter) oder ganz ohne
 * (Benachrichtigungen): Ihr einziges Gerät ist ein Dienst, ohne Kacheln „Funktion“ und ohne Raum;
 * gleiche Regel wie `ensureServiceAssets` im Core
 */
export function isServiceConnection(provides: readonly string[]): boolean {
  return functionFits("service", provides);
}

/**
 * Funktionen der Startblöcke: an einer neuen Dienst-Verbindung (`service`) ein Dienst, sonst die
 * fehlenden Vorschläge oder die erste freie (oder keine)
 */
export function initialFunctions(
  missing: readonly AssetFn[],
  firstFree: AssetFn | undefined,
  service = false,
): (AssetFn | "")[] {
  if (service) return ["service"];
  return missing.length > 0 ? [...missing] : [firstFree ?? ""];
}

/**
 * Name eines Blocks: Verbindungsname bei genau einem Block an einer Verbindung ohne Gerät (`single`),
 * sonst „<Verbindung> <Funktion>“; gekürzt wird der Verbindungsname, damit die Funktion bleibt
 */
export function blockName(
  connection: string,
  fn: AssetFn | "",
  single: boolean,
  translate: Translate,
): string {
  if (single) return connection.slice(0, MAX_NAME);
  if (fn === "") return "";
  const label = translate(`shell.devices.fn.${fn}`);
  const room = Math.max(0, MAX_NAME - label.length - 1);
  return `${connection.slice(0, room).trimEnd()} ${label}`.trim().slice(0, MAX_NAME);
}

/** Funktion des Links „+ Weiteres Gerät“: nächste fehlende aus `missing`, sonst die erste freie */
export function nextFunction(
  missing: readonly AssetFn[],
  free: readonly AssetFn[],
): AssetFn | undefined {
  return missing[0] ?? free[0];
}

/** Ausschnitt eines Blocks in Schritt 3, an dem ein Fehler hängen kann */
export interface BlockRef {
  fn: string;
  room: string;
  circuit: string;
}

/** Block, zu dem ein Fehler von `POST /api/v1/assets` gehört, sonst `-1` (Fehler unter allen) */
export function blockOfError(
  blocks: readonly BlockRef[],
  code: string,
  details: Record<string, unknown>,
): number {
  const find = (test: (block: BlockRef) => boolean) => blocks.findIndex(test);
  if (code === "room-not-found") return find((block) => block.room === details.id);
  if (code === "circuit-not-found") return find((block) => block.circuit === details.id);
  if (typeof details.function === "string") return find((block) => block.fn === details.function);
  return -1;
}
