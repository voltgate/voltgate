// Navigation als reine Funktion: Gruppe „Betrieb“ (alle, mit „Geräte“), „Verwaltung“ (nur Admin) und die
// vier mobilen Reiter Übersicht, Geräte, Verlauf und „Mehr“ (für angemeldete User „Konto“)
import { REQUIRED_ADDONS } from "@voltgate/sdk/internal";
import type { Scope, UserRole, ViewInfo } from "@voltgate/sdk/schema";
import { LEGACY_VIEW_ICONS } from "@voltgate/ui";
import { DEVICES_PATH, HOUSE_PATH, pagePath, SETTINGS_PATH } from "./routes.js";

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
  /** Rolle des angemeldeten Benutzers; `null` ohne Sitzung (anonym, Token) */
  role?: UserRole | null;
  /** Seiten (`page`) der aktiven Addons */
  pages: readonly ViewInfo[];
  deviceCount: number;
  updateCount: number;
}

const OVERVIEW: NavItem = { path: "/overview", label: "shell.nav.overview", icon: "home" };
const DEVICES: NavItem = { path: DEVICES_PATH, label: "shell.nav.devices", icon: "plug" };
const HISTORY: NavItem = { path: "/history", label: "shell.nav.history", icon: "chart" };
const MORE: NavItem = { path: "/more", label: "shell.nav.more", icon: "menu" };
const ACCOUNT: NavItem = { path: "/account", label: "shell.nav.account", icon: "user" };

function pageItem(view: ViewInfo): NavItem {
  const icon = view.icon ? (LEGACY_VIEW_ICONS[view.icon] ?? view.icon) : "tiles";
  return { path: pagePath(view), label: view.label ?? view.element, icon };
}

/** „Verwaltung“ (nur Admin) */
function adminItems(updateCount: number): NavItem[] {
  return [
    { path: HOUSE_PATH, label: "shell.nav.house", icon: "home" },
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
  const admin = input.scope === "admin" ? adminItems(input.updateCount) : [];
  const devices = { ...DEVICES, count: input.deviceCount };
  return {
    run: [OVERVIEW, devices, HISTORY, ...pages],
    admin,
    mobile: [OVERVIEW, devices, HISTORY, input.role === "user" ? ACCOUNT : MORE],
  };
}

/** Aktiv bei gleichem Pfad oder einem Unterpfad */
export function isActive(item: NavItem, path: string): boolean {
  return path === item.path || path.startsWith(`${item.path}/`);
}

/** Einträge von „Betrieb“, die nicht schon als mobiler Reiter erscheinen („Mehr“ bzw. „Weitere Seiten“) */
export function moreRunItems(model: NavModel): NavItem[] {
  return model.run.filter((item) => !model.mobile.some((tab) => tab.path === item.path));
}
