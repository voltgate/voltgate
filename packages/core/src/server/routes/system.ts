// /api/v1/system: Informationen für die Shell, Health und Logs
import {
  ErrorResponse,
  type SessionInfo,
  SystemHealth,
  SystemInfo,
  SystemLogs,
} from "@voltgate/sdk/schema";
import type { RequestAuth } from "../../auth/service.js";
import type { CoreContext } from "../../context.js";
import { API_VERSION, VERSION } from "../../version.js";
import type { App } from "../types.js";

const TAGS = ["system"];
const PUBLIC = { scope: "public" } as const;

export function systemRoutes(app: App, ctx: CoreContext): void {
  infoRoute(app, ctx);
  const healthSchema = { tags: TAGS, response: { 200: SystemHealth } };
  app.get("/api/v1/system/health", { config: PUBLIC, schema: healthSchema }, async () =>
    systemHealth(ctx),
  );
  const logsSchema = {
    tags: TAGS,
    response: { 200: SystemLogs, 401: ErrorResponse, 403: ErrorResponse },
  };
  app.get("/api/v1/system/logs", { config: { scope: "admin" }, schema: logsSchema }, async () => ({
    lines: ctx.logRing.lines(),
  }));
}

function infoRoute(app: App, ctx: CoreContext): void {
  const infoSchema = { tags: TAGS, response: { 200: SystemInfo } };
  app.get("/api/v1/system/info", { config: PUBLIC, schema: infoSchema }, async (request) => ({
    version: VERSION,
    api: API_VERSION,
    setupRequired: ctx.auth.setupRequired(),
    publicRead: ctx.auth.publicRead,
    timezone: ctx.system.timezone(),
    houseName: ctx.system.get().houseName ?? null,
    session: sessionInfo(request.auth),
  }));
}

/** Teil der Anfrage-Auth, den Shell und Views sehen */
function sessionInfo(auth: RequestAuth): SessionInfo {
  const { authenticated, scope, user, switchable } = auth;
  return { authenticated, scope, user, switchable };
}

export function systemHealth(ctx: CoreContext): SystemHealth {
  return {
    status: "ok",
    version: VERSION,
    api: API_VERSION,
    uptime: Math.floor((ctx.clock.now() - ctx.startedAt) / 1000),
    ...ctx.control.health(),
  };
}
