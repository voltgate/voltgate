// Reine Hilfen der Geräteliste: Gruppen nach Raum (Etagen von unten nach oben, dann Außen), „Ohne
// Raum“, „Nicht eingeordnet“ (Verbindungen ohne Gerät) und „Dienste“; Filter, Kopfzahlen, Status und
// was die Spalte „Steuerung“ zeigt.
import type {
  Asset,
  ConsumerMode,
  ConsumerStatus,
  DeviceInfo,
  Floor,
  Room,
  StrategyInfo,
} from "@voltgate/sdk/schema";
import { canSwitch, type SwitchSession } from "@voltgate/sdk/view";
import type { BadgeVariant } from "@voltgate/ui";
import type { Translate } from "../../i18n.js";
import { floorLabel } from "../house/house-model.js";
import { STATE_VARIANT } from "./device-view.js";

export type GroupKind = "room" | "none" | "unassigned" | "services";

export interface DeviceGroup {
  /** Raum-ID bzw. `none`, `unassigned`, `services` */
  key: string;
  kind: GroupKind;
  room?: Room;
  /** Etage des Raums, `null` = Außen */
  floor?: Floor | null;
  assets: Asset[];
  /** Nur „Nicht eingeordnet“: Verbindungen ohne Gerät */
  devices: DeviceInfo[];
}

const bySort = (a: { sort: number }, b: { sort: number }) => a.sort - b.sort;

/** Räume nach Etage von unten nach oben, Außen zuletzt, innerhalb nach Reihenfolge */
function orderedRooms(rooms: readonly Room[], floors: readonly Floor[]): Room[] {
  const level = new Map(floors.map((floor) => [floor.id, floor.level]));
  const rank = (room: Room) =>
    room.floor === null ? Number.MAX_SAFE_INTEGER : (level.get(room.floor) ?? 0);
  return [...rooms].sort((a, b) => rank(a) - rank(b) || a.sort - b.sort);
}

function group(kind: GroupKind, key: string, assets: Asset[], devices: DeviceInfo[] = []) {
  return { kind, key, assets: [...assets].sort(bySort), devices };
}

/** Gruppen je Raum in der Reihenfolge von `orderedRooms` */
function roomGroups(
  placed: readonly Asset[],
  rooms: readonly Room[],
  floors: readonly Floor[],
): DeviceGroup[] {
  return orderedRooms(rooms, floors).map((room) => ({
    ...group(
      "room",
      room.id,
      placed.filter((asset) => asset.room === room.id),
    ),
    room,
    floor: floors.find((floor) => floor.id === room.floor) ?? null,
  }));
}

const nonEmpty = (each: DeviceGroup) => each.assets.length > 0 || each.devices.length > 0;

/** Gruppen der Liste; leere Gruppen entfallen */
export function groupAssets(
  assets: readonly Asset[],
  rooms: readonly Room[],
  floors: readonly Floor[],
  devices: readonly DeviceInfo[],
): DeviceGroup[] {
  const placed = assets.filter((asset) => asset.function !== "service");
  const used = new Set(assets.map((asset) => asset.device));
  const services = assets.filter((asset) => asset.function === "service");
  const withoutRoom = placed.filter((asset) => asset.room === null);
  const unassigned = devices.filter((device) => !used.has(device.id));
  const groups: DeviceGroup[] = [
    ...roomGroups(placed, rooms, floors),
    group("none", "none", withoutRoom),
    group("unassigned", "unassigned", [], unassigned),
    group("services", "services", services),
  ];
  return groups.filter(nonEmpty);
}

/** Etage (`all`, ID der Etage, `outside`, `services`), Funktion (`all` oder Funktion), Suche */
export interface ListFilter {
  floor: string;
  fn: string;
  query: string;
}

export const NO_FILTER: ListFilter = { floor: "all", fn: "all", query: "" };

/** Passt die Gruppe zur Etage? „Ohne Raum“ und „Nicht eingeordnet“ nur bei „Alle“ */
function floorMatches(group: DeviceGroup, floor: string): boolean {
  if (floor === "all") return true;
  if (floor === "services") return group.kind === "services";
  if (group.kind !== "room") return false;
  return floor === "outside" ? group.room?.floor === null : group.room?.floor === floor;
}

/**
 * Filtert die Gruppen; die Suche trifft Name, Modell und Typ der Verbindung (über `searchText`) und
 * Raum, ohne Groß- und Kleinschreibung
 */
export function filterGroups(
  groups: readonly DeviceGroup[],
  filter: ListFilter,
  searchText: (device: string) => string,
): DeviceGroup[] {
  const query = filter.query.trim().toLocaleLowerCase();
  const hit = (...texts: string[]) =>
    query === "" || texts.some((text) => text.toLocaleLowerCase().includes(query));
  const fits = (asset: Asset, room: string) =>
    (filter.fn === "all" || asset.function === filter.fn) &&
    hit(asset.name, searchText(asset.device), room);
  return groups
    .filter((each) => floorMatches(each, filter.floor))
    .map((each) => ({
      ...each,
      assets: each.assets.filter((asset) => fits(asset, each.room?.name ?? "")),
      devices: filter.fn === "all" ? each.devices.filter((d) => hit(d.name, searchText(d.id))) : [],
    }))
    .filter(nonEmpty);
}

export interface Headline {
  devices: number;
  rooms: number;
  controlled: number;
  services: number;
}

/** „N Geräte in M Räumen · K geregelt · D Dienste“ (Dienste zählen nicht als Geräte) */
export function headline(assets: readonly Asset[]): Headline {
  const placed = assets.filter((asset) => asset.function !== "service");
  const rooms = new Set(placed.map((asset) => asset.room).filter((room) => room !== null));
  const controlled = placed.filter(
    (asset) => (asset.function === "consumer" && asset.switchable) || asset.function === "storage",
  );
  return {
    devices: placed.length,
    rooms: rooms.size,
    controlled: controlled.length,
    services: assets.length - placed.length,
  };
}

export interface StatusBadge {
  /** i18n-Schlüssel */
  key: string;
  params?: Record<string, string>;
  variant: BadgeVariant;
}

/** Handschaltung vor Zustand der Verbindung; ein ausgeschalteter Verbraucher zeigt „aus“ */
export function statusOf(
  consumer: ConsumerStatus | undefined,
  device: DeviceInfo | undefined,
  time: (ms: number) => string,
): StatusBadge {
  const manual = consumer?.manual;
  if (manual)
    return manual.until === null
      ? { key: "shell.devices.status.manual", variant: "warning" }
      : {
          ...{ key: "shell.devices.status.manualUntil", variant: "warning" },
          params: { time: time(manual.until) },
        };
  const state = device?.status.state ?? "offline";
  if (state === "ok" && consumer?.kind !== "meter" && consumer?.on === false)
    return { key: "shell.devices.status.off", variant: "neutral" };
  return { key: `shell.devices.status.${state}`, variant: STATE_VARIANT[state] };
}

export type Control =
  | { kind: "switch"; mode: ConsumerMode }
  | { kind: "mode"; mode: ConsumerMode }
  | { kind: "measure" }
  | { kind: "strategy"; name: string | null }
  | { kind: "none" };

/**
 * Spalte „Steuerung“: Modus-Schalter, wenn die Sitzung das Gerät schalten darf (`canSwitch`), sonst
 * der Modus mit Schloss; ohne Erlaubnis „Nur Messen“; Speicher „Smart · <Strategie>“ bzw. „Normal“
 */
export function controlOf(
  asset: Asset,
  consumer: ConsumerStatus | undefined,
  session: SwitchSession,
  strategies: readonly StrategyInfo[],
): Control {
  if (asset.function === "storage") {
    const strategy = strategies.find((each) => each.enabledTargets.includes(asset.id));
    return { kind: "strategy", name: strategy?.name ?? null };
  }
  if (asset.function !== "consumer") return { kind: "none" };
  if (!asset.switchable || !consumer || consumer.kind === "meter") return { kind: "measure" };
  return { kind: canSwitch(session, asset) ? "switch" : "mode", mode: consumer.mode };
}

/** „16 Geräte in 11 Räumen · 7 geregelt · 2 Dienste“; Räume und Dienste nur, wenn es sie gibt */
export function headlineText(h: Headline, t: Translate): string {
  const ns = "shell.devices.headline";
  const count = (key: string, n: number) =>
    n === 1 ? t(`${ns}.${key}One`) : t(`${ns}.${key}`, { count: n });
  const devices =
    h.rooms > 0
      ? `${count("devices", h.devices)} ${count("rooms", h.rooms)}`
      : count("devices", h.devices);
  const parts = [devices, t(`${ns}.controlled`, { count: h.controlled })];
  if (h.services > 0) parts.push(count("services", h.services));
  return parts.join(" · ");
}

export interface FloorOption {
  value: string;
  label: string;
}

/** Etagen-Filter: Alle, Etagen von unten nach oben, Außen und Dienste, soweit belegt */
export function floorOptions(
  floors: readonly Floor[],
  rooms: readonly Room[],
  assets: readonly Asset[],
  t: Translate,
): FloorOption[] {
  const sorted = [...floors].sort((a, b) => a.level - b.level);
  const options: FloorOption[] = [{ value: "all", label: t("shell.devices.filter.all") }];
  for (const floor of sorted)
    options.push({ value: floor.id, label: floorLabel(floor.level, floor.name, t).short });
  if (rooms.some((room) => room.floor === null))
    options.push({ value: "outside", label: t("shell.devices.filter.outside") });
  if (assets.some((asset) => asset.function === "service"))
    options.push({ value: "services", label: t("shell.devices.filter.services") });
  return options;
}
