// Navigation als reine Funktion: Gruppe „Betrieb“ (alle), „Verwaltung“ (nur Admin) und die vier mobilen Reiter
import { REQUIRED_ADDONS } from "@voltgate/sdk/internal";
import type { Scope, ViewInfo } from "@voltgate/sdk/schema";
import { LEGACY_VIEW_ICONS } from "@voltgate/ui";
import { pagePath, SETTINGS_PATH } from "./routes.js";

export interface NavItem {
  path: string;
  /** i18n-Schlüssel (Shell oder Addon) */
  label: string;
  /** Name für `voltgate-icon` */
  icon: string;
  /** Zähler rechts, z. B. Geräte oder Updates */
  count?: number;
  /** Eingeklappt ein Punkt statt der Zahl (nur bei Hinweisen wie Updates) */
  dot?: boolean;
}

export interface NavModel {
  run: NavItem[];
  admin: NavItem[];
  mobile: NavItem[];
}

export interface NavInput {
  scope: Scope | null;
  /** Seiten (`page`) der aktiven Addons */
  pages: readonly ViewInfo[];
  deviceCount: number;
  updateCount: number;
}

const OVERVIEW: NavItem = { path: "/overview", label: "shell.nav.overview", icon: "home" };
const HISTORY: NavItem = { path: "/history", label: "shell.nav.history", icon: "chart" };
const MORE: NavItem = { path: "/more", label: "shell.nav.more", icon: "menu" };

function pageItem(view: ViewInfo): NavItem {
  const icon = view.icon ? (LEGACY_VIEW_ICONS[view.icon] ?? view.icon) : "tiles";
  return { path: pagePath(view), label: view.label ?? view.element, icon };
}

/** „Verwaltung“ (nur Admin) */
function adminItems(deviceCount: number, updateCount: number): NavItem[] {
  return [
    { path: "/devices", label: "shell.nav.devices", icon: "plug", count: deviceCount },
    { path: "/users", label: "shell.nav.users", icon: "users" },
    {
      ...{ path: "/addons", label: "shell.nav.addons", icon: "addons" },
      ...{ count: updateCount, dot: true },
    },
    { path: SETTINGS_PATH, label: "shell.nav.settings", icon: "sliders" },
  ];
}

export function navModel(input: NavInput): NavModel {
  const pages = input.pages.filter((view) => !REQUIRED_ADDONS.includes(view.addon)).map(pageItem);
  const admin = input.scope === "admin" ? adminItems(input.deviceCount, input.updateCount) : [];
  // Reiter 2: erste Addon-Seite, sonst „Geräte“ für den Admin (bis T2), sonst entfällt er
  const second = pages[0] ?? admin[0];
  return {
    run: [OVERVIEW, HISTORY, ...pages],
    admin,
    mobile: [OVERVIEW, ...(second ? [second] : []), HISTORY, MORE],
  };
}

/** Aktiv bei gleichem Pfad oder einem Unterpfad */
export function isActive(item: NavItem, path: string): boolean {
  return path === item.path || path.startsWith(`${item.path}/`);
}
