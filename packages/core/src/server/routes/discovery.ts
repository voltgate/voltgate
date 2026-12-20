// /api/v1/discovery: Inbox der gefundenen Geräte, Suche auf Knopfdruck, „Ignorieren“ (nur Admins)
import { DiscoveryList, DiscoveryParams, ErrorResponse } from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["discovery"];
const errors = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };
const response = { 200: DiscoveryList, ...errors };

export function discoveryRoutes(app: App, ctx: CoreContext): void {
  app.get(
    "/api/v1/discovery",
    { config: { scope: "admin" }, schema: { tags: TAGS, response } },
    async () => ctx.discovery.list(),
  );
  app.post(
    "/api/v1/discovery/scan",
    { config: { scope: "admin" }, schema: { tags: TAGS, response } },
    async () => ctx.discovery.scan(),
  );
  app.post(
    "/api/v1/discovery/:id/ignore",
    { config: { scope: "admin" }, schema: { tags: TAGS, params: DiscoveryParams, response } },
    async (request) => ctx.discovery.ignore(request.params.id),
  );
}
