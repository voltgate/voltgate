// /api/v1/site: abgeleiteter Anlagenbaum (nur lesen; Änderungen über /api/v1/assets und /api/v1/house)
import { ErrorResponse, Site } from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

export function siteRoutes(app: App, ctx: CoreContext): void {
  const schema = {
    tags: ["site"],
    response: { 200: Site, 401: ErrorResponse, 403: ErrorResponse },
  };
  app.get("/api/v1/site", { config: { scope: "read" }, schema }, async () => ctx.site.get());
}
