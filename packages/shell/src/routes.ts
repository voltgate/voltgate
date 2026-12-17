// Feste Routen der Shell als reine Funktion: Hash-Pfad → Seite. Pflicht-Views (Übersicht, Verlauf) haben
// eigene Routen, Seiten anderer Addons laufen unter `#/a/<addon>/<pfad>`; Unbekanntes führt zur Übersicht.
import { REQUIRED_ADDONS } from "@voltgate/sdk/internal";
import type { ViewInfo } from "@voltgate/sdk/schema";

/** Reiter der Seite „Addons“: `#/addons` (Installiert) bzw. `#/addons/<tab>` */
export const ADDONS_TABS = ["installed", "marketplace", "strategies", "catalogs"] as const;
export type AddonsTab = (typeof ADDONS_TABS)[number];

export type Route =
  | { kind: "login" }
  | { kind: "overview" }
  | { kind: "history" }
  | { kind: "devices" }
  | { kind: "more" }
  | { kind: "settings"; decisions: boolean }
  | { kind: "users" }
  | { kind: "account" }
  | { kind: "addons"; tab: AddonsTab }
  | { kind: "addon"; id: string }
  | { kind: "addon-page"; addon: string; path: string }
  | { kind: "redirect"; to: string };

export const START_PATH = "/overview";
export const SETTINGS_PATH = "/settings";
/** Ganzes Entscheidungs-Log (aus der Karte „Entscheidungen“) */
export const DECISIONS_PATH = "/settings/decisions";

const FIXED: Record<string, Route> = {
  "/login": { kind: "login" },
  "/overview": { kind: "overview" },
  "/history": { kind: "history" },
  "/devices": { kind: "devices" },
  "/more": { kind: "more" },
  [SETTINGS_PATH]: { kind: "settings", decisions: false },
  [DECISIONS_PATH]: { kind: "settings", decisions: true },
  "/users": { kind: "users" },
  "/account": { kind: "account" },
  "/addons": { kind: "addons", tab: "installed" },
};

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
  const addons = addonsRoute(path);
  if (addons) return addons;
  const page = parsePagePath(path);
  if (page && !requiredAddons.includes(page.addon)) return { kind: "addon-page", ...page };
  return { kind: "redirect", to: START_PATH };
}
