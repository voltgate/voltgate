// /api/v1/dashboard: Anordnung der Übersicht der Sitzung lesen und ändern (PUT ändert nur die
// angegebenen Felder; Regeln in `DashboardService`)
import { DashboardLayout, DashboardLayoutPatch, ErrorResponse } from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["dashboard"];
const READ = { scope: "read" } as const;
const errors = { 400: ErrorResponse, 401: ErrorResponse, 403: ErrorResponse };

export function dashboardRoutes(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, response: { 200: DashboardLayout, ...errors } };
  app.get("/api/v1/dashboard", { config: READ, schema }, async (request) =>
    ctx.dashboard.get(request.auth.user),
  );
  const putSchema = { ...schema, body: DashboardLayoutPatch };
  app.put("/api/v1/dashboard", { config: READ, schema: putSchema }, async (request) =>
    ctx.dashboard.update(request.auth.user, request.body),
  );
}
