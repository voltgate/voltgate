// Favoriten: die der Sitzung, ohne Sitzung (Lesen ohne Anmeldung, Token) die des ältesten Admins.
// Setzen braucht immer eine Sitzung und geht für jedes Gerät außer Diensten. Jede Änderung meldet
// das WS-Thema `favorites` mit dem betroffenen Benutzer.
import { HttpError } from "@voltgate/sdk/internal";
import type { FavoriteList, SessionUser } from "@voltgate/sdk/schema";
import type { AssetRepo } from "../assets/asset-repo.js";
import type { EventHub } from "../server/events.js";
import { FAVORITES_TOPIC, type FavoriteStore } from "./favorites.js";
import type { UserStore } from "./users.js";

export interface FavoriteServiceDeps {
  favorites: Pick<FavoriteStore, "list" | "add" | "remove">;
  users: Pick<UserStore, "oldestAdmin">;
  assets: Pick<AssetRepo, "find">;
  events: Pick<EventHub, "register" | "publish">;
}

/** Benutzer der Sitzung; `null` ohne Sitzung */
type FavoriteUser = Pick<SessionUser, "id"> | null;

export class FavoriteService {
  constructor(private readonly deps: FavoriteServiceDeps) {
    deps.events.register(FAVORITES_TOPIC, () => ({ user: null }));
  }

  /** Favoriten der Sitzung, sonst die des ältesten Admins, vor dem Setup keine */
  list(user: FavoriteUser): FavoriteList {
    const { favorites, users } = this.deps;
    if (user) return { assets: favorites.list(user.id), owner: "session" };
    const admin = users.oldestAdmin();
    return admin
      ? { assets: favorites.list(admin.id), owner: "admin" }
      : { assets: [], owner: null };
  }

  /** Setzt einen Favoriten ans Ende; Dienste nicht */
  add(user: FavoriteUser, assetId: string): FavoriteList {
    const owner = this.owner(user);
    this.assertFavoritable(assetId);
    this.deps.favorites.add(owner.id, assetId);
    return this.changed(owner);
  }

  remove(user: FavoriteUser, assetId: string): FavoriteList {
    const owner = this.owner(user);
    this.deps.favorites.remove(owner.id, assetId);
    return this.changed(owner);
  }

  private owner(user: FavoriteUser): Pick<SessionUser, "id"> {
    if (!user) throw new HttpError(403, "forbidden", "Favorites need a user session");
    return user;
  }

  private assertFavoritable(assetId: string): void {
    const asset = this.deps.assets.find(assetId);
    if (!asset)
      throw new HttpError(404, "asset-not-found", `Device ${assetId} not found`, { id: assetId });
    if (asset.function === "service")
      throw new HttpError(422, "function-invalid", "Services cannot be favorites", { id: assetId });
  }

  private changed(user: Pick<SessionUser, "id">): FavoriteList {
    this.deps.events.publish(FAVORITES_TOPIC, { user: user.id });
    return this.list(user);
  }
}
