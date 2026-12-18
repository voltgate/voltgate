// Favoriten der Sitzung für Geräteliste und Gerätedetail: lädt `GET /api/v1/favorites`, setzt und
// löscht über PUT/DELETE und lädt nach, wenn eine andere Seite desselben Benutzers etwas ändert
// (WS `favorites`). Ohne Sitzung gibt es keinen Stern.
import type { FavoriteList } from "@voltgate/sdk/schema";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { currentSession } from "../../access.js";
import { api } from "../../api.js";
import { guarded } from "../../errors.js";
import { afterSnapshot, subscribe } from "../../ws.js";

type Host = ReactiveControllerHost & { error: string };

export class FavoritesController implements ReactiveController {
  private assets = new Set<string>();
  private stop: (() => void) | undefined;

  constructor(private readonly host: Host) {
    host.addController(this);
  }

  /** Stern nur mit Sitzung eines Benutzers */
  get enabled(): boolean {
    return currentSession().user !== null;
  }

  has(id: string): boolean {
    return this.assets.has(id);
  }

  hostConnected(): void {
    void this.load();
    this.stop = subscribe(
      "favorites",
      afterSnapshot(() => void this.load()),
    );
  }

  hostDisconnected(): void {
    this.stop?.();
    this.stop = undefined;
  }

  /** Setzt bzw. löscht einen Favoriten; ein Fehler erscheint in `error` des Hosts */
  toggle(id: string, on: boolean): Promise<void> {
    return guarded(this.host, async () => {
      const method = on ? "PUT" : "DELETE";
      this.apply(
        await api<FavoriteList>(`/api/v1/favorites/${encodeURIComponent(id)}`, { method }),
      );
    });
  }

  private load(): Promise<void> {
    if (!this.enabled) return Promise.resolve();
    return guarded(this.host, async () => this.apply(await api<FavoriteList>("/api/v1/favorites")));
  }

  private apply(list: FavoriteList): void {
    this.assets = new Set(list.assets);
    this.host.requestUpdate();
  }
}
