// /api/v1/system: Informationen für die Shell, Health, Logs, Log-Level und Journal
import {
  ErrorResponse,
  JournalQuery,
  LogLevelBody,
  LogLevelStatus,
  type SessionInfo,
  SystemHealth,
  SystemInfo,
  SystemLogs,
} from "@voltgate/sdk/schema";
import Type from "typebox";
import type { RequestAuth } from "../../auth/service.js";
import type { CoreContext } from "../../context.js";
import { API_VERSION, VERSION } from "../../version.js";
import { attachment } from "../attachment.js";
import type { App } from "../types.js";

const TAGS = ["system"];
const PUBLIC = { scope: "public" } as const;
const ADMIN = { scope: "admin" } as const;
const errors = { 400: ErrorResponse, 401: ErrorResponse, 403: ErrorResponse, 422: ErrorResponse };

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
  app.get("/api/v1/system/logs", { config: ADMIN, schema: logsSchema }, async () => ({
    lines: ctx.logRing.lines(),
  }));
  logLevelRoutes(app, ctx);
  journalRoute(app, ctx);
}

/** Journal als gzip; ohne systemd bzw. wenn journalctl scheitert 503 `journal-unavailable` */
function journalRoute(app: App, ctx: CoreContext): void {
  const file = Type.Unknown({ description: "Journal als Text, gzip (application/gzip)" });
  const schema = {
    ...{ tags: TAGS, querystring: JournalQuery },
    response: { 200: file, ...errors, 503: ErrorResponse },
  };
  app.get("/api/v1/system/journal", { config: ADMIN, schema }, async (request, reply) => {
    const stream = await ctx.journal.open(request.query.range, ctx.system.timezone());
    return reply
      .type("application/gzip")
      .header("content-disposition", attachment(ctx, "voltgate-journal", "log.gz"))
      .send(stream);
  });
}

/** Log-Level zur Laufzeit (→ ADR-038) */
function logLevelRoutes(app: App, ctx: CoreContext): void {
  const getSchema = { tags: TAGS, response: { 200: LogLevelStatus, ...errors } };
  app.get("/api/v1/system/log-level", { config: ADMIN, schema: getSchema }, async () =>
    ctx.logLevel.status(),
  );
  const putSchema = {
    tags: TAGS,
    description: "Set the log level; debug needs a duration (24h, 7d, permanent)",
    body: LogLevelBody,
    response: { 200: LogLevelStatus, ...errors },
  };
  app.put("/api/v1/system/log-level", { config: ADMIN, schema: putSchema }, async (request) =>
    ctx.logLevel.set(request.body, request.auth.actor?.by),
  );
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
