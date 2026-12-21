// Anordnung der Übersicht: die der Sitzung, ohne Sitzung (Lesen ohne Anmeldung, Token) die
// Standard-Anordnung. Ändern braucht eine Sitzung; nur die angegebenen Felder ändern sich.
import { HttpError } from "@voltgate/sdk/internal";
import type { DashboardLayout, DashboardLayoutPatch, SessionUser } from "@voltgate/sdk/schema";
import { emptyLayout, type DashboardStore } from "./dashboards.js";

/** Benutzer der Sitzung; `null` ohne Sitzung */
type DashboardUser = Pick<SessionUser, "id"> | null;

export class DashboardService {
  constructor(private readonly store: Pick<DashboardStore, "get" | "set">) {}

  get(user: DashboardUser): DashboardLayout {
    return user ? this.store.get(user.id) : emptyLayout();
  }

  update(user: DashboardUser, patch: DashboardLayoutPatch): DashboardLayout {
    if (!user) throw new HttpError(403, "forbidden", "The dashboard layout needs a user session");
    const layout = { ...this.store.get(user.id), ...patch };
    this.store.set(user.id, layout);
    return layout;
  }
}
