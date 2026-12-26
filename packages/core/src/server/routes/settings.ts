// /api/v1/settings/security und /api/v1/settings/system (Hausname, Adresse, Zeitzone, Standort, Historie)
import {
  ErrorResponse,
  SecuritySettings,
  SecuritySettingsBody,
  SystemSettings,
  SystemSettingsBody,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["settings"];
const errors = { 400: ErrorResponse, 401: ErrorResponse, 422: ErrorResponse, 403: ErrorResponse };
const ADMIN = { scope: "admin" } as const;

export function settingsRoutes(app: App, ctx: CoreContext): void {
  securityRoutes(app, ctx);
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

function securityRoutes(app: App, ctx: CoreContext): void {
  const getSchema = { tags: TAGS, response: { 200: SecuritySettings, ...errors } };
  app.get("/api/v1/settings/security", { config: ADMIN, schema: getSchema }, async () =>
    securitySettings(ctx),
  );
  const putSchema = { ...getSchema, body: SecuritySettingsBody };
  app.put("/api/v1/settings/security", { config: ADMIN, schema: putSchema }, async (request) => {
    const { publicRead, allowedHosts } = request.body;
    if (publicRead !== undefined) ctx.auth.publicRead = publicRead;
    if (allowedHosts !== undefined) ctx.hosts.save(allowedHosts);
    const saved = securitySettings(ctx);
    // Die Domains sind privat: Im Log steht nur ihre Zahl
    const logged = { publicRead: saved.publicRead, allowedHosts: saved.allowedHosts.length };
    ctx.logger.info("security settings changed", { ...logged, by: request.auth.actor?.by });
    return saved;
  });
}

function securitySettings(ctx: CoreContext): SecuritySettings {
  const { auth, hosts } = ctx;
  return {
    ...{ publicRead: auth.publicRead, allowedHosts: hosts.list() },
    configHosts: [...hosts.fromConfig],
  };
}
