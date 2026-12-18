// /api/v1/favorites: Favoriten der Sitzung lesen und setzen. Ohne Sitzung (Lesen ohne Anmeldung,
// Token) liefert GET die Favoriten des ältesten Admins; Setzen braucht immer eine Sitzung.
import { HttpError } from "@voltgate/sdk/internal";
import { ErrorResponse, FavoriteList, FavoriteParams } from "@voltgate/sdk/schema";
import type { FastifyRequest } from "fastify";
import { FAVORITES_TOPIC } from "../../auth/favorites.js";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["favorites"];
const READ = { scope: "read" } as const;
const errors = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse, 422: ErrorResponse };

export function favoriteRoutes(app: App, ctx: CoreContext): void {
  ctx.events.register(FAVORITES_TOPIC, () => ({ user: null }));
  const listSchema = { tags: TAGS, response: { 200: FavoriteList, ...errors } };
  app.get("/api/v1/favorites", { config: READ, schema: listSchema }, async (request) =>
    favoritesOf(ctx, request),
  );
  const schema = { ...listSchema, params: FavoriteParams };
  app.put("/api/v1/favorites/:assetId", { config: READ, schema }, async (request) =>
    change(ctx, request, request.params.assetId, "add"),
  );
  app.delete("/api/v1/favorites/:assetId", { config: READ, schema }, async (request) =>
    change(ctx, request, request.params.assetId, "remove"),
  );
}

/** Favoriten der Sitzung, sonst die des ältesten Admins, vor dem Setup keine */
function favoritesOf(ctx: CoreContext, request: FastifyRequest): FavoriteList {
  const { favorites, users } = ctx.auth;
  const user = request.auth.user;
  if (user) return { assets: favorites.list(user.id), owner: "session" };
  const admin = users.oldestAdmin();
  return admin ? { assets: favorites.list(admin.id), owner: "admin" } : { assets: [], owner: null };
}

/** Setzen bzw. Löschen; jedes Gerät außer Diensten, nur mit Sitzung */
function change(
  ctx: CoreContext,
  request: FastifyRequest,
  assetId: string,
  action: "add" | "remove",
): FavoriteList {
  const user = request.auth.user;
  if (!user) throw new HttpError(403, "forbidden", "Favorites need a user session");
  if (action === "add") assertFavoritable(ctx, assetId);
  ctx.auth.favorites[action](user.id, assetId);
  ctx.events.publish(FAVORITES_TOPIC, { user: user.id });
  return favoritesOf(ctx, request);
}

function assertFavoritable(ctx: CoreContext, assetId: string): void {
  const asset = ctx.assets.repo.find(assetId);
  if (!asset)
    throw new HttpError(404, "asset-not-found", `Device ${assetId} not found`, { id: assetId });
  if (asset.function === "service") {
    throw new HttpError(422, "function-invalid", "Services cannot be favorites", { id: assetId });
  }
}
