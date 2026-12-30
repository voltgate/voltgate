// Reine Hilfen des Gerätedetails: Pille im Seitenkopf, passende Strategien, „Heute“ (nur Verbraucher, einziger Erzeuger
// und Netz, Entscheidung 8 im Plan T2), Karten je Funktion und die Unterzeile.
import type {
  Asset,
  ConsumerStatus,
  EnergyTotals,
  Floor,
  Room,
  StrategyInfo,
} from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";
import type { Translate } from "../../i18n.js";
import { floorLabel } from "../house/house-model.js";

const NS = "shell.devices.pill";

export interface Pill {
  text: string;
  variant: BadgeVariant;
}

function clock(ms: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(ms);
}

/** Verbraucher: „Hand bis 13:30“, „Smart · wartet“, „An“ …; ohne Erlaubnis „Nur Messen“ */
function consumerPill(consumer: ConsumerStatus, t: Translate, locale: string): Pill {
  const { manual } = consumer;
  if (manual)
    return manual.until === null
      ? { text: t(`${NS}.manual`), variant: "warning" }
      : { text: t(`${NS}.manualUntil`, { time: clock(manual.until, locale) }), variant: "warning" };
  if (consumer.mode !== "smart")
    return {
      text: t(`core.control.mode.${consumer.mode}`),
      variant: consumer.mode === "on" ? "success" : "neutral",
    };
  return { text: t(consumer.on ? `${NS}.smartOn` : `${NS}.smartWaiting`), variant: "info" };
}

/**
 * Pille aus Modus und Zustand; Speicher „Smart · <Strategie>“ bzw. „Normal“; andere Funktionen ohne
 * Pille (`null`)
 */
export function pillOf(
  asset: Asset,
  consumer: ConsumerStatus | undefined,
  strategy: string | null,
  t: Translate,
  locale: string,
): Pill | null {
  if (asset.function === "storage")
    return strategy === null
      ? { text: t(`${NS}.normal`), variant: "neutral" }
      : { text: t(`${NS}.strategy`, { name: strategy }), variant: "success" };
  if (asset.function !== "consumer") return null;
  if (!asset.switchable || !consumer || consumer.kind === "meter")
    return { text: t(`${NS}.measure`), variant: "neutral" };
  return consumerPill(consumer, t, locale);
}

export type Today =
  { kind: "energy"; wh: number } | { kind: "grid"; import: number; export: number } | null;

/** Energie von heute: Verbraucher aus `consumers`, der einzige Erzeuger aus `pv`, das Netz */
export function todayOf(asset: Asset, totals: EnergyTotals, assets: readonly Asset[]): Today {
  switch (asset.function) {
    case "consumer": {
      const wh = totals.consumers[asset.id];
      return wh === undefined ? null : { kind: "energy", wh };
    }
    case "producer": {
      const producers = assets.filter((each) => each.function === "producer");
      return producers.length === 1 ? { kind: "energy", wh: totals.pv } : null;
    }
    case "grid":
      return { kind: "grid", import: totals.gridImport, export: totals.gridExport };
    default:
      return null;
  }
}

/** Karten zwischen Statusleiste und „Technik“ */
export type CardKind = "outlook" | "strategies" | "asset" | "control" | "notifications";

export interface DetailLayout {
  /** Über die ganze Breite */
  top: CardKind[];
  left: CardKind[];
  right: CardKind[];
}

/**
 * Aufbau nach Funktion (Entwurf F): mit passender Strategie oben die Vorschau, links die
 * Strategien; rechts „Im Haus“, bei Verbrauchern und Speichern „Regelung“ und zuletzt
 * „Benachrichtigungen“. Ist links leer, liegen die rechten Karten nebeneinander
 */
export function cardsOf(fn: Asset["function"], strategies: boolean): DetailLayout {
  const controlled = fn === "consumer" || fn === "storage";
  const planned = controlled && strategies;
  return {
    top: planned ? ["outlook"] : [],
    left: planned ? ["strategies"] : [],
    right: controlled ? ["asset", "control", "notifications"] : ["asset", "notifications"],
  };
}

/** Aktive Strategien mit Zielen der Funktion des Geräts (Verbraucher, Speicher) in der Reihenfolge */
export function strategiesFor(
  asset: Pick<Asset, "function">,
  strategies: readonly StrategyInfo[],
): StrategyInfo[] {
  const fn = asset.function;
  if (fn !== "consumer" && fn !== "storage") return [];
  return strategies
    .filter((each) => each.targets.includes(fn))
    .sort((a, b) => a.priority - b.priority);
}

/** „Technikraum · KG · Shelly Pro 1PM“; ohne Raum nur der Typ, draußen mit „Außen“ */
export function subtitleOf(
  room: Room | undefined,
  floors: readonly Floor[],
  typeName: string,
  t: Translate,
): string {
  if (!room) return typeName;
  const floor = floors.find((each) => each.id === room.floor);
  const where = floor ? floorLabel(floor.level, floor.name, t).short : t("shell.house.outside");
  return [room.name, where, typeName].filter((part) => part !== "").join(" · ");
}

/** Dauer in Sekunden als „30 s“, „15 min“, „2 h“ bzw. „1 h 30 min“ */
export function durationText(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${minutes} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
