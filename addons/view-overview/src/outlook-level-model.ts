// Ladestand der Hausbatterie ohne Kurve (rein, ohne DOM): Zahl, Zustand und ob der Wert veraltet ist.
// Die Zeit des letzten Werts steht nur im Thema `datapoints`.
import type { LiveNode } from "@voltgate/sdk/schema";
import { dayOf, timeOfDay } from "@voltgate/sdk/view";
import type { Datapoints } from "./datapoints.js";
import { storageFlow } from "./outlook-head.js";
import type { TextEnv } from "./outlook-model.js";
import { socText } from "./outlook-storage-model.js";

const NS = "view-overview.outlook.storage.level";

export interface Level {
  /** Ladestand in Prozent, `null` ohne jeden Wert */
  value: number | null;
  text: string;
  /** „entlädt mit 317 W“ bzw. „zuletzt um 17:02“ */
  state: string;
  stale: boolean;
}

export interface LevelInput {
  node: LiveNode | undefined;
  /** Verbindung des Speichers, zu der die Datenpunkte gehören */
  device: string | null;
  datapoints: Datapoints | undefined;
  /** Zeit der Anlage */
  now: number;
}

export function levelOf(input: LevelInput, env: TextEnv): Level {
  const { node, device, datapoints, now } = input;
  const last = datapoints?.find(
    (each) => each.device === device && each.capability === "battery@1" && each.key === "soc",
  );
  const value = node?.soc ?? (typeof last?.value === "number" ? last.value : null);
  const text = value === null ? "–" : socText(value, env.locale);
  if (node?.quality === "good") {
    const state = node.power === null ? "" : storageFlow(node.power, env);
    return { value, text, state, stale: false };
  }
  // Ohne Live-Daten ist noch offen, ob der Wert veraltet ist
  if (!node || value === null) return { value, text, state: "", stale: node !== undefined };
  return { value, text, state: staleText(last?.ts, now, env), stale: true };
}

/** „zuletzt um 17:02“, an einem früheren Tag mit Datum; ohne Zeitpunkt „veraltet“ */
function staleText(ts: number | undefined, now: number, { t, locale, timezone }: TextEnv): string {
  if (!ts) return t(`${NS}.stale`);
  const time = timeOfDay(ts, timezone);
  if (dayOf(ts, timezone) === dayOf(now, timezone)) return t(`${NS}.staleAt`, { time });
  const format = new Intl.DateTimeFormat(locale, {
    ...{ day: "2-digit", month: "2-digit", timeZone: timezone },
  });
  return t(`${NS}.staleOn`, { date: format.format(ts), time });
}
