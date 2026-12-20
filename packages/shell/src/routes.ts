// Feste Routen der Shell als reine Funktion: Hash-Pfad → Seite. Pflicht-Views (Übersicht, Verlauf) haben
// eigene Routen, Seiten anderer Addons laufen unter `#/a/<addon>/<pfad>`; Unbekanntes führt zur Übersicht.
import { REQUIRED_ADDONS } from "@voltgate/sdk/internal";
import { NODE_ID_PATTERN, type ViewInfo } from "@voltgate/sdk/schema";

/** Reiter der Seite „Addons“: `#/addons` (Installiert) bzw. `#/addons/<tab>` */
export const ADDONS_TABS = ["installed", "marketplace", "strategies", "catalogs"] as const;
export type AddonsTab = (typeof ADDONS_TABS)[number];

/** Reiter der Seite „Haus“ unter `#/house/<tab>` */
export const HOUSE_TABS = ["location", "rooms", "electric"] as const;
export type HouseTab = (typeof HOUSE_TABS)[number];

export type Route =
  | { kind: "login" }
  | { kind: "overview" }
  | { kind: "history" }
  | { kind: "devices" }
  | { kind: "device"; id: string }
  | { kind: "device-new"; addon?: string }
  | { kind: "more" }
  | { kind: "settings"; decisions: boolean }
  | { kind: "users" }
  | { kind: "user"; id: number }
  | { kind: "account" }
  | { kind: "house"; tab: HouseTab }
  | { kind: "addons"; tab: AddonsTab }
  | { kind: "addon"; id: string }
  | { kind: "addon-page"; addon: string; path: string }
  | { kind: "redirect"; to: string };

export const START_PATH = "/overview";
export const SETTINGS_PATH = "/settings";
/** Seite „Haus“; ohne Reiter geht es zum Standort */
export const HOUSE_PATH = "/house";
/**
 * Geräteliste; `/devices/<id>` ist ein Gerät, `/devices/new` der Dialog „Gerät hinzufügen“ und
 * `/devices/new/<addon>` derselbe Dialog mit den Gerätetypen eines Addons
 */
export const DEVICES_PATH = "/devices";
export const NEW_DEVICE_PATH = "/devices/new";
/** Seite „Benutzer“; `/users/<id>` ist ein Benutzer */
export const USERS_PATH = "/users";
/** Ganzes Entscheidungs-Log (aus der Karte „Entscheidungen“) */
export const DECISIONS_PATH = "/settings/decisions";

const FIXED: Record<string, Route> = {
  "/login": { kind: "login" },
  "/overview": { kind: "overview" },
  "/history": { kind: "history" },
  [DEVICES_PATH]: { kind: "devices" },
  [NEW_DEVICE_PATH]: { kind: "device-new" },
  "/more": { kind: "more" },
  [SETTINGS_PATH]: { kind: "settings", decisions: false },
  [DECISIONS_PATH]: { kind: "settings", decisions: true },
  [USERS_PATH]: { kind: "users" },
  "/account": { kind: "account" },
  "/addons": { kind: "addons", tab: "installed" },
  [HOUSE_PATH]: { kind: "redirect", to: housePath("location") },
};

/** Pfad eines Reiters der Seite „Haus“ */
export function housePath(tab: HouseTab): string {
  return `${HOUSE_PATH}/${tab}`;
}

/** `/house/<reiter>`, sonst `undefined` */
function houseRoute(path: string): Route | undefined {
  const tab = HOUSE_TABS.find((id) => path === housePath(id));
  return tab ? { kind: "house", tab } : undefined;
}

/** Seite eines Geräts */
export function devicePath(id: string): string {
  return `${DEVICES_PATH}/${id}`;
}

/** „Gerät hinzufügen“, mit `addon` gleich für die Gerätetypen dieses Addons */
export function newDevicePath(addon?: string): string {
  return addon ? `${NEW_DEVICE_PATH}/${addon}` : NEW_DEVICE_PATH;
}

/** `/devices/new/<addon>` mit gültiger Addon-ID, sonst `undefined` */
function newDeviceRoute(path: string): Route | undefined {
  const match = /^\/devices\/new\/([a-z][a-z0-9-]*)$/.exec(path);
  return match?.[1] ? { kind: "device-new", addon: match[1] } : undefined;
}

const DEVICE_ID = new RegExp(NODE_ID_PATTERN);

/** `/devices/<id>` mit gültiger Knoten-ID, sonst `undefined` */
function deviceRoute(path: string): Route | undefined {
  const id = path.startsWith(`${DEVICES_PATH}/`) ? path.slice(DEVICES_PATH.length + 1) : "";
  return DEVICE_ID.test(id) ? { kind: "device", id } : undefined;
}

/** Benutzer `id` auf der Seite „Benutzer“ */
export function userPath(id: number): string {
  return `${USERS_PATH}/${id}`;
}

/** `/users/<id>` mit positiver Ganzzahl, sonst `undefined` */
function userRoute(path: string): Route | undefined {
  const match = /^\/users\/([1-9][0-9]{0,8})$/.exec(path);
  return match?.[1] ? { kind: "user", id: Number(match[1]) } : undefined;
}

/** Pfad eines Reiters der Seite „Addons“ */
export function addonsTabPath(tab: AddonsTab): string {
  return tab === "installed" ? "/addons" : `/addons/${tab}`;
}

/** Route einer Seite: `/a/<addon>` bzw. `/a/<addon>/<pfad>` */
export function pagePath(view: Pick<ViewInfo, "addon" | "path">): string {
  return `/a/${view.addon}${view.path ? `/${view.path}` : ""}`;
}

/** `/a/<addon>/<pfad>` → Addon und Pfad, sonst `undefined` */
export function parsePagePath(path: string): { addon: string; path: string } | undefined {
  const match = /^\/a\/([a-z][a-z0-9-]*)(?:\/([a-z0-9-]+))?\/?$/.exec(path);
  return match ? { addon: match[1] ?? "", path: match[2] ?? "" } : undefined;
}

/** `/addons/<reiter>` bzw. `/addons/<addon-id>`; die Reiter gehen vor gleichnamigen Addons */
function addonsRoute(path: string): Route | undefined {
  const match = /^\/addons\/([a-z][a-z0-9-]*)$/.exec(path);
  if (!match?.[1]) return undefined;
  const tab = ADDONS_TABS.find((id) => id !== "installed" && id === match[1]);
  return tab ? { kind: "addons", tab } : { kind: "addon", id: match[1] };
}

/** Hash-Pfad → Route; Seiten der Pflicht-Addons gibt es nur unter ihren festen Routen */
export function resolveRoute(path: string, requiredAddons = REQUIRED_ADDONS): Route {
  const fixed = FIXED[path];
  if (fixed) return fixed;
  const section =
    addonsRoute(path) ??
    houseRoute(path) ??
    newDeviceRoute(path) ??
    deviceRoute(path) ??
    userRoute(path);
  if (section) return section;
  const page = parsePagePath(path);
  if (page && !requiredAddons.includes(page.addon)) return { kind: "addon-page", ...page };
  return { kind: "redirect", to: START_PATH };
}
