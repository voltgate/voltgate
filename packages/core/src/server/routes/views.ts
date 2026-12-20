// /api/v1/views: aktive Views für die Shell, mit den Capabilities der Anlage (für `requires`)
import { ErrorResponse, ViewList } from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const errors = { 401: ErrorResponse, 403: ErrorResponse };

export function viewRoutes(app: App, ctx: CoreContext): void {
  const schema = { tags: ["views"], response: { 200: ViewList, ...errors } };
  app.get("/api/v1/views", { config: { scope: "read" }, schema }, async () => ctx.views.list());
}
