// /api/v1/favorites: Favoriten der Sitzung lesen und setzen (Regeln in `FavoriteService`)
import { ErrorResponse, FavoriteList, FavoriteParams } from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["favorites"];
const READ = { scope: "read" } as const;
const errors = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse, 422: ErrorResponse };

export function favoriteRoutes(app: App, ctx: CoreContext): void {
  const listSchema = { tags: TAGS, response: { 200: FavoriteList, ...errors } };
  app.get("/api/v1/favorites", { config: READ, schema: listSchema }, async (request) =>
    ctx.favorites.list(request.auth.user),
  );
  const schema = { ...listSchema, params: FavoriteParams };
  app.put("/api/v1/favorites/:assetId", { config: READ, schema }, async (request) =>
    ctx.favorites.add(request.auth.user, request.params.assetId),
  );
  app.delete("/api/v1/favorites/:assetId", { config: READ, schema }, async (request) =>
    ctx.favorites.remove(request.auth.user, request.params.assetId),
  );
}
