// Anordnung der Übersicht je Benutzer (`user_dashboard`, JSON); beim Entfernen eines Benutzers per
// CASCADE gelöscht. Gelesen werden nur Listen von Texten und Einstellungen mit einfachen Werten;
// Fehlendes gilt als Standard.
import type { CardOptions, DashboardLayout } from "@voltgate/sdk/schema";
import type { Database } from "../db/database.js";

const FIELDS = ["kpis", "main", "cards", "devices"] as const;

/** Leere Listen = Standard-Anordnung */
export function emptyLayout(): DashboardLayout {
  return { kpis: [], main: [], cards: [], devices: [], cardOptions: {} };
}

/** Gespeichertes JSON als vollständige Anordnung; ungültige Felder fallen weg */
export function layoutOf(value: unknown): DashboardLayout {
  const layout = emptyLayout();
  if (typeof value !== "object" || value === null) return layout;
  for (const field of FIELDS) {
    const list = (value as Record<string, unknown>)[field];
    if (Array.isArray(list)) layout[field] = list.filter((key) => typeof key === "string");
  }
  layout.cardOptions = cardOptionsOf((value as Record<string, unknown>).cardOptions);
  return layout;
}

/** Einstellungen je Karte; nur Objekte, darin nur Texte, Zahlen und Wahrheitswerte */
function cardOptionsOf(value: unknown): Record<string, CardOptions> {
  if (!isObject(value)) return {};
  const result: Record<string, CardOptions> = {};
  for (const [card, options] of Object.entries(value)) {
    if (!isObject(options)) continue;
    const simple = Object.entries(options).filter((entry): entry is [string, Simple] =>
      isSimple(entry[1]),
    );
    result[card] = Object.fromEntries(simple);
  }
  return result;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type Simple = CardOptions[string];

function isSimple(value: unknown): value is Simple {
  return ["string", "number", "boolean"].includes(typeof value);
}

export interface UserDashboard {
  user: number;
  layout: DashboardLayout;
}

export class DashboardStore {
  constructor(private readonly db: Database) {}

  get(userId: number): DashboardLayout {
    const row = this.db.prepare("SELECT layout FROM user_dashboard WHERE user_id = ?").get(userId);
    return row ? layoutOf(JSON.parse(String(row.layout))) : emptyLayout();
  }

  set(userId: number, layout: DashboardLayout): void {
    this.db
      .prepare(
        `INSERT INTO user_dashboard (user_id, layout) VALUES (?, ?)
         ON CONFLICT (user_id) DO UPDATE SET layout = excluded.layout`,
      )
      .run(userId, JSON.stringify(layout));
  }

  /** Alle Anordnungen nach Benutzer (Backup) */
  all(): UserDashboard[] {
    const rows = this.db
      .prepare("SELECT user_id, layout FROM user_dashboard ORDER BY user_id")
      .all();
    return rows.map((row) => ({
      user: Number(row.user_id),
      layout: layoutOf(JSON.parse(String(row.layout))),
    }));
  }

  deleteAll(): void {
    this.db.prepare("DELETE FROM user_dashboard").run();
  }
}
