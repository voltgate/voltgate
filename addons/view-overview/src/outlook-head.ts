// Kopf des Popups „Verhalten im Modus Smart“ (rein, ohne DOM): Unterzeile mit Raum und aktueller
// Leistung, Pille mit dem Modus. Was das Gerät gerade tut, kommt aus den Live-Werten der Karte, der
// Modus aus dem Ausblick, eine Pause der Regelung aus dem Thema `control`.
// Vorzeichen laut docs/capabilities.md: Speicher + = Entladen.
import type {
  AssetOutlook,
  BatteryMode,
  ConsumerMode,
  ConsumerStatus,
  LiveNode,
  Reason,
} from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";
import type { RowAsset } from "./favorites-model.js";
import { powerText } from "./format.js";
import { IDLE_POWER } from "./kpis.js";
import type { TextEnv } from "./outlook-model.js";
import { isPlanCharging, planOf, socText } from "./outlook-storage-model.js";

export interface HeadInput {
  /** `null`, solange der Ausblick lädt */
  outlook: AssetOutlook | null;
  asset: Pick<RowAsset, "function">;
  node?: LiveNode | undefined;
  consumer?: ConsumerStatus | undefined;
  /** Name des Raums, leer ohne Raum */
  room: string;
  /** Grund, warum die Regelung pausiert, sonst `null` */
  pause: Reason | null;
}

export interface Pill {
  text: string;
  variant: BadgeVariant;
}

export interface Head {
  /** „Werkstatt · entlädt mit 317 W“, leer ohne Raum und Wert */
  sub: string;
  pill: Pill | null;
}

type HeadEnv = Omit<TextEnv, "timezone">;

const NS = "view-overview.outlook.head";

export function headOf(input: HeadInput, env: HeadEnv): Head {
  return { sub: subOf(input, env), pill: input.outlook && pillOf(input, input.outlook, env) };
}

/** Der letzte bekannte Wert des Speichers ist veraltet oder fehlt (ohne Live-Daten noch offen) */
export function isStorageStale({ asset, node }: Pick<HeadInput, "asset" | "node">): boolean {
  return asset.function === "storage" && node !== undefined && node.quality !== "good";
}

function subOf(input: HeadInput, env: HeadEnv): string {
  const state = input.asset.function === "storage" ? storageState(input, env) : usage(input, env);
  return [input.room, state].filter(Boolean).join(" · ");
}

/**
 * „entlädt mit 317 W“, „lädt mit 4,0 kW“ bzw. „ruht“; ohne guten Wert nichts. Lädt der Plan gerade,
 * steht der Ladestand davor („34 %, lädt mit 4,0 kW“), weil die Kurve „jetzt“ dann nicht beschriftet
. Ohne Kurve
 * stehen Ladestand und Leistung groß im Inhalt
 */
function storageState({ node, outlook }: HeadInput, { t, locale }: HeadEnv): string | null {
  if (outlook && !planOf(outlook)) return null;
  if (node?.quality !== "good" || node.power === null) return null;
  const flow = storageFlow(node.power, { t, locale });
  const charging = outlook !== null && isPlanCharging(outlook);
  const soc = charging && typeof node.soc === "number" ? [socText(node.soc, locale)] : [];
  return [...soc, flow].join(", ");
}

/** Was der Speicher mit dieser Leistung tut (+ = Entladen) */
export function storageFlow(watts: number, { t, locale }: HeadEnv): string {
  if (Math.abs(watts) < IDLE_POWER) return t(`${NS}.idle`);
  const power = powerText(Math.abs(watts), locale);
  return t(`${NS}.${watts > 0 ? "discharging" : "charging"}`, { power });
}

/** Leistung eines Verbrauchers; ohne guten Wert nichts */
function usage({ consumer, node }: HeadInput, { locale }: HeadEnv): string | null {
  const { power, quality } = consumer ?? node ?? { power: null, quality: null };
  return power === null || quality !== "good" ? null : powerText(power, locale);
}

const MODE_PILLS: Record<BatteryMode, string> = {
  normal: "selfUse",
  charge: "gridCharge",
  hold: "hold",
};

/** Modus als Pille: veraltet, nur messen, pausiert, sonst was die Regelung vorgibt */
function pillOf(input: HeadInput, outlook: AssetOutlook, { t }: HeadEnv): Pill | null {
  if (isStorageStale(input)) return { text: t(`${NS}.stale`), variant: "warning" };
  if (outlook.switching !== "allowed") return { text: t(`${NS}.readOnly`), variant: "neutral" };
  if (outlook.function === "consumer") return consumerPill(outlook, t);
  if (input.pause) return { text: t(`${NS}.paused`), variant: "warning" };
  const mode = MODE_PILLS[outlook.battery?.mode ?? "normal"];
  return { text: t(`${NS}.${mode}`), variant: "success" };
}

/** Farben wie am Modus-Schalter: „An“ grün, „Smart“ gelb, „Aus“ grau */
const MODE_VARIANT: Record<ConsumerMode, BadgeVariant> = {
  off: "neutral",
  smart: "smart",
  on: "success",
};

/** „An (Handschaltung)“ bzw. der gesetzte Modus */
function consumerPill({ manual, mode }: AssetOutlook, t: HeadEnv["t"]): Pill | null {
  if (manual) {
    const state = t(`view-overview.outlook.state.${manual.mode}`);
    return { text: t(`${NS}.manual`, { state }), variant: MODE_VARIANT[manual.mode] };
  }
  if (!mode) return null;
  return { text: t(`core.control.mode.${mode}`), variant: MODE_VARIANT[mode] };
}
