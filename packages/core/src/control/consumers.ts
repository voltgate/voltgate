// Verbraucher der Anlage in Prioritätsreihenfolge mit Art, Modus und Regelparametern
import {
  defaultManualPolicy,
  MANUAL_POLICIES,
  PHASE_SWITCH,
  type ConsumerKind,
  type ConsumerMode,
  type ManualOverride,
  type SettingValues,
  type SiteNode,
} from "@voltgate/sdk/schema";
import { HttpError, safeStatesOf } from "@voltgate/sdk/internal";
import type { ConsumerParams } from "./allocator.js";
import type { ControlStore } from "./control-store.js";

export interface ControlConsumer {
  node: SiteNode;
  kind: ConsumerKind;
  /** Wirksamer Modus: Handschaltung vor dem gesetzten Modus */
  mode: ConsumerMode;
  /** Gesetzter Modus (ohne Handschaltung) */
  baseMode: ConsumerMode;
  manual: ManualOverride | null;
  params: ConsumerParams;
  /** 1 = höchste Priorität */
  priority: number;
}

/** Art aus der Capability: Schalter, Wallbox oder nur gemessen */
export function kindOf(node: SiteNode): ConsumerKind {
  if (node.capability === "switch@1") return "switch";
  if (node.capability === "charger@1") return "charger";
  return "meter";
}

/** Gespeicherte Reihenfolge zuerst, neue Verbraucher in der Reihenfolge des Baums danach */
export function consumersOf(nodes: readonly SiteNode[], store: ControlStore): ControlConsumer[] {
  const order = store.order();
  const rank = (node: SiteNode) => {
    const index = order.indexOf(node.id);
    return index === -1 ? order.length : index;
  };
  return nodes
    .filter((node) => node.type === "consumer")
    .sort((a, b) => rank(a) - rank(b))
    .map((node, index) => consumerOf(node, store, index + 1));
}

function consumerOf(node: SiteNode, store: ControlStore, priority: number): ControlConsumer {
  const kind = kindOf(node);
  const baseMode = store.mode(node.id);
  const manual = store.manual(node.id);
  const params = paramsOf(store.consumerSettings(node.id), kind);
  return { node, kind, mode: manual?.mode ?? baseMode, baseMode, manual, params, priority };
}

export function paramsOf(values: SettingValues, kind: ConsumerKind = "switch"): ConsumerParams {
  const number = (key: string, fallback: number) => numberValue(values, key) ?? fallback;
  return {
    ...choices(values, kind),
    nominalPower: numberValue(values, "nominalPower"),
    sunShare: number("sunShare", 100),
    gridTolerance: number("gridTolerance", 0),
    onDelay: number("onDelay", 60),
    offDelay: number("offDelay", 180),
    minRuntime: number("minRuntime", 0),
    minOffTime: number("minOffTime", 0),
    minPower: numberValue(values, "minPower"),
    maxPower: numberValue(values, "maxPower"),
    expireAt: typeof values.expireAt === "string" ? values.expireAt : "00:00",
    phaseSwitchDelay: number("phaseSwitchDelay", 300),
  };
}

/** Gespeicherte Werte, wie sie gelten: ein für die Art nicht erlaubter sicherer Zustand ist `off` */
export function effectiveSettings(values: SettingValues, kind: ConsumerKind): SettingValues {
  return { ...values, safeState: choices(values, kind).safeState };
}

/** Lehnt einen sicheren Zustand ab, den die Art nicht kennt (Wallbox: `on`), mit 422 */
export function assertSafeState(kind: ConsumerKind, values: SettingValues): void {
  if (values.safeState !== "on" || safeStatesOf(kind).includes("on")) return;
  throw new HttpError(422, "settings-invalid", "Invalid settings: safeState", {
    fields: { safeState: { code: "option" } },
  });
}

/** Auswahlfelder mit Defaults; `safeState` und `onManual` je nach Art */
function choices(values: SettingValues, kind: ConsumerKind) {
  return {
    safeState: oneOf(values.safeState, safeStatesOf(kind), "off"),
    onManual: oneOf(values.onManual, MANUAL_POLICIES, defaultManualPolicy(kind)),
    phaseSwitch: oneOf(values.phaseSwitch, PHASE_SWITCH, "auto"),
  };
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function numberValue(values: SettingValues, key: string): number | null {
  const value = values[key];
  return typeof value === "number" ? value : null;
}
