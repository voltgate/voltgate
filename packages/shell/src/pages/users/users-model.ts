// Reine Hilfen der Seite „Benutzer“ und von „Mein Konto“: letzte Anmeldung, Zusammenfassung der Freigaben,
// Vorschlag für den Anmeldenamen, Auswahl der Rolle, Baum der Freigaben (Räume mit freigebbaren Geräten)
import { addDays, dayOf, timeOfDay } from "@voltgate/sdk/internal";
import { grantable } from "@voltgate/sdk/view";
import type { Asset, DeviceInfo, Floor, Room, UserInfo, UserRole } from "@voltgate/sdk/schema";
import { groupAssets } from "../devices/list-model.js";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** „heute, 12:31“, „gestern, 21:14“, sonst das Datum; ohne Zeitpunkt „noch nie“ */
export function lastLoginText(
  ts: number | null,
  now: number,
  timezone: string,
  t: Translate,
  locale = "de",
): string {
  if (ts === null) return t("shell.users.never");
  const day = dayOf(ts, timezone);
  const time = timeOfDay(ts, timezone);
  if (day === dayOf(now, timezone)) return t("shell.users.today", { time });
  if (day === addDays(dayOf(now, timezone), -1)) return t("shell.users.yesterday", { time });
  const format = { day: "2-digit", month: "2-digit", year: "numeric", timeZone: timezone } as const;
  return new Intl.DateTimeFormat(locale, format).format(ts);
}

/** „darf alle schalten“ (Admin) bzw. „darf N Geräte schalten“ */
export function grantSummary(user: Pick<UserInfo, "role" | "grants">, t: Translate): string {
  if (user.role === "admin") return t("shell.users.grantsAll");
  const count = user.grants.length;
  if (count <= 1) return t(count === 0 ? "shell.users.grantsNone" : "shell.users.grantsOne");
  return t("shell.users.grantsCount", { count });
}

const UMLAUTS: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/** Anmeldename aus dem Namen: erstes Wort, klein, Umlaute umschrieben, nur erlaubte Zeichen */
export function suggestLogin(name: string): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  return first
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUTS[c] ?? c)
    .normalize("NFD")
    .replace(/[^a-z0-9._-]/g, "")
    .slice(0, 32);
}

/** Optionen der Auswahl Admin|User */
export function roleOptions(t: Translate): { value: UserRole; label: string }[] {
  return (["admin", "user"] as const).map((value) => ({
    value,
    label: t(`shell.user.role.${value}`),
  }));
}

/** Gerät im Baum der Freigaben; `locked` = ohne „Schalten erlauben“ (Freigabe wirkt nicht) */
export interface GrantItem {
  asset: Asset;
  locked: boolean;
}

/** Raum (bzw. „Ohne Raum“ mit `room: undefined`) mit seinen freigebbaren Geräten */
export interface GrantRoom {
  key: string;
  room?: Room;
  /** Etage des Raums, `null` = Außen */
  floor?: Floor | null;
  items: GrantItem[];
}

export type RoomState = "all" | "none" | "some";

/** Räume wie in der Geräteliste (Etagen, Außen, „Ohne Raum“) mit freigebbaren Geräten; leere entfallen */
export function grantTree(
  assets: readonly Asset[],
  devices: readonly DeviceInfo[],
  rooms: readonly Room[],
  floors: readonly Floor[],
): GrantRoom[] {
  const provides = new Map(devices.map((device) => [device.id, device.provides]));
  const canGrant = (asset: Asset) => grantable(asset.function, provides.get(asset.device) ?? []);
  return groupAssets(assets, rooms, floors, devices)
    .filter((group) => group.kind === "room" || group.kind === "none")
    .map((group) => ({
      ...{ key: group.key, room: group.room, floor: group.floor },
      items: group.assets.filter(canGrant).map((asset) => ({ asset, locked: !asset.switchable })),
    }))
    .filter((room) => room.items.length > 0);
}

/** Nur Geräte mit Erlaubnis lassen sich in der Oberfläche an- und abhaken */
const open = (room: GrantRoom) => room.items.filter((item) => !item.locked);

/** „ganzer Raum“: alle, keins oder ein Teil der Geräte mit Erlaubnis freigegeben */
export function roomState(room: GrantRoom, grants: readonly string[]): RoomState {
  const ids = open(room).map((item) => item.asset.id);
  const granted = ids.filter((id) => grants.includes(id)).length;
  if (granted === 0) return "none";
  return granted === ids.length ? "all" : "some";
}

/** Hakt alle Geräte mit Erlaubnis des Raums an (bzw. ab, wenn schon alle angehakt sind) */
export function toggleRoom(room: GrantRoom, grants: readonly string[]): string[] {
  const ids = open(room).map((item) => item.asset.id);
  if (roomState(room, grants) === "all") return grants.filter((id) => !ids.includes(id));
  return [...new Set([...grants, ...ids])];
}

/** „5 von 9 schaltbaren Geräten“: Nenner = freigebbar und erlaubt */
export function grantCount(tree: readonly GrantRoom[], grants: readonly string[]) {
  const ids = tree.flatMap((room) => open(room).map((item) => item.asset.id));
  return { granted: ids.filter((id) => grants.includes(id)).length, total: ids.length };
}
