// /api/v1/settings/security, /api/v1/settings/dashboard (Kartenreihenfolge) und
// /api/v1/settings/system (Hausname, Adresse, Zeitzone, Standort, Historie)
import {
  DashboardSettings,
  ErrorResponse,
  SecuritySettings,
  SystemSettings,
  SystemSettingsBody,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["settings"];
const errors = { 400: ErrorResponse, 401: ErrorResponse, 422: ErrorResponse, 403: ErrorResponse };
const ADMIN = { scope: "admin" } as const;

const DASHBOARD_KEY = "dashboard.order";

export function settingsRoutes(app: App, ctx: CoreContext): void {
  securityRoutes(app, ctx);
  dashboardRoutes(app, ctx);
  systemSettingsRoutes(app, ctx);
}

function systemSettingsRoutes(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, response: { 200: SystemSettings, ...errors } };
  app.get("/api/v1/settings/system", { config: ADMIN, schema }, async () => ctx.system.get());
  const putSchema = { ...schema, body: SystemSettingsBody };
  app.put("/api/v1/settings/system", { config: ADMIN, schema: putSchema }, async (request) => {
    const saved = ctx.system.save(request.body);
    // Die Adresse ist privat und landet nie im Log
    const { address, ...logged } = saved;
    ctx.logger.info("system settings changed", { ...logged, addressSet: address !== undefined });
    return saved;
  });
}

function dashboardRoutes(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, response: { 200: DashboardSettings, ...errors } };
  app.get("/api/v1/settings/dashboard", { config: { scope: "read" }, schema }, async () => ({
    order: ctx.settings.get<string[]>(DASHBOARD_KEY, []),
  }));
  const putSchema = { ...schema, body: DashboardSettings };
  app.put("/api/v1/settings/dashboard", { config: ADMIN, schema: putSchema }, async (request) => {
    ctx.settings.set(DASHBOARD_KEY, request.body.order);
    return { order: request.body.order };
  });
}

function securityRoutes(app: App, ctx: CoreContext): void {
  const getSchema = { tags: TAGS, response: { 200: SecuritySettings, ...errors } };
  app.get("/api/v1/settings/security", { config: ADMIN, schema: getSchema }, async () => ({
    publicRead: ctx.auth.publicRead,
  }));
  const putSchema = { ...getSchema, body: SecuritySettings };
  app.put("/api/v1/settings/security", { config: ADMIN, schema: putSchema }, async (request) => {
    ctx.auth.publicRead = request.body.publicRead;
    ctx.logger.info("security settings changed", { publicRead: request.body.publicRead });
    return { publicRead: ctx.auth.publicRead };
  });
}
