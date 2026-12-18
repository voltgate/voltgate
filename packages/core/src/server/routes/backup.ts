// /api/v1/backup: Konfiguration exportieren und importieren (mit Vorschau), Snapshot der Historie
import { errorMessage } from "@voltgate/sdk/internal";
import {
  ConfigBackup,
  ConfigImportQuery,
  ConfigImportResult,
  ErrorResponse,
} from "@voltgate/sdk/schema";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import Type from "typebox";
import { exportConfig, importConfig, previewImport } from "../../backup/config-export.js";
import { historySnapshot } from "../../backup/snapshot.js";
import type { CoreContext } from "../../context.js";
import { dayOf } from "../../history/time.js";
import { SecretBox } from "../../secrets/secret-box.js";
import { VERSION } from "../../version.js";
import type { App } from "../types.js";

const TAGS = ["backup"];
const ADMIN = { scope: "admin" } as const;
const errors = { 400: ErrorResponse, 401: ErrorResponse, 422: ErrorResponse, 403: ErrorResponse };
/** Größe eines Backups (JSON) */
const BACKUP_LIMIT = 10 * 1024 * 1024;

export function backupRoutes(app: App, ctx: CoreContext): void {
  exportRoute(app, ctx);
  importRoute(app, ctx);
  historyRoute(app, ctx);
}

/** Dateiname mit dem heutigen Tag in der Zeitzone des Systems */
function attachment(ctx: CoreContext, prefix: string, extension: string): string {
  const day = dayOf(ctx.clock.now(), ctx.system.timezone());
  return `attachment; filename="${prefix}-${day}.${extension}"`;
}

function historyRoute(app: App, ctx: CoreContext): void {
  const file = Type.Unknown({ description: "SQLite-Datei (application/vnd.sqlite3)" });
  const schema = { tags: TAGS, response: { 200: file, ...errors } };
  app.get("/api/v1/backup/history", { config: ADMIN, schema }, async (_request, reply) => {
    ctx.history.flush();
    const snapshot = await historySnapshot(ctx.historyDb);
    const stream = createReadStream(snapshot.path);
    stream.on("close", () => {
      snapshot.remove().catch((err: unknown) => {
        ctx.logger.warn("history snapshot not removed", { error: errorMessage(err) });
      });
    });
    return reply
      .type("application/vnd.sqlite3")
      .header("content-disposition", attachment(ctx, "voltgate-history", "db"))
      .send(stream);
  });
}

function exportRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, response: { 200: ConfigBackup, ...errors } };
  app.get("/api/v1/backup/config", { config: ADMIN, schema }, async (_request, reply) => {
    void reply.header("content-disposition", attachment(ctx, "voltgate-config", "json"));
    return exportConfig(ctx.db, ctx.clock.now(), VERSION);
  });
}

function importRoute(app: App, ctx: CoreContext): void {
  const box = new SecretBox(join(ctx.config.dataDir, "secret.key"));
  const target = { db: ctx.db, box, sessions: ctx.auth.sessions };
  const schema = {
    ...{ tags: TAGS, querystring: ConfigImportQuery, body: ConfigBackup },
    response: { 200: ConfigImportResult, ...errors },
  };
  const options = { config: ADMIN, schema, bodyLimit: BACKUP_LIMIT };
  app.post("/api/v1/backup/config", options, async (request) => {
    if (request.query.preview) return previewImport(target, request.body);
    const result = importConfig(target, request.body);
    const { assets, circuits, devices, missingAddons, users, tokens } = result;
    ctx.logger.warn("config imported, restart required", {
      ...{ assets, circuits, devices, missingAddons: missingAddons.length, users, tokens },
      dropped: result.dropped.length,
    });
    return result;
  });
}
