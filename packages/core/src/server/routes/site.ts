// /api/v1/site: Anlagenbaum lesen (read) und als Ganzes speichern (admin, mit Version)
import { ErrorResponse, Site, SitePutBody } from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["site"];
const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  422: ErrorResponse,
  403: ErrorResponse,
  409: ErrorResponse,
};

export function siteRoutes(app: App, ctx: CoreContext): void {
  const getSchema = { tags: TAGS, response: { 200: Site, ...errors } };
  app.get("/api/v1/site", { config: { scope: "read" }, schema: getSchema }, async () =>
    ctx.site.get(),
  );
  const putSchema = { tags: TAGS, body: SitePutBody, response: { 200: Site, ...errors } };
  app.put("/api/v1/site", { config: { scope: "admin" }, schema: putSchema }, async (request) =>
    ctx.site.put(request.body),
  );
}
