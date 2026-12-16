// POST /api/v1/addons/<id>/uploads: Datei direkt nach <dataDir>/addon-data/<id>/uploads/ streamen
import { HttpError } from "@voltgate/sdk/internal";
import { AddonParams, ErrorResponse, UploadQuery, UploadResult } from "@voltgate/sdk/schema";
import { randomBytes } from "node:crypto";
import { createWriteStream, type WriteStream } from "node:fs";
import { once } from "node:events";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import type { CoreContext } from "../context.js";
import type { App } from "../server/types.js";
import { AddonError } from "./errors.js";

const MB = 1024 * 1024;
const FALLBACK_NAME = "upload.bin";

const UPLOAD_SCHEMA = {
  tags: ["addons"],
  description:
    "Stream a file (application/octet-stream) to the addon; requires `permissions.upload`",
  params: AddonParams,
  querystring: UploadQuery,
  response: {
    201: UploadResult,
    400: ErrorResponse,
    403: ErrorResponse,
    404: ErrorResponse,
    413: ErrorResponse,
    422: ErrorResponse,
  },
};

/** Eigener Kontext: der Body bleibt ein Stream und umgeht damit das 1-MB-Limit der Routen */
export function uploadRoutes(app: App, ctx: CoreContext): void {
  app.addContentTypeParser("application/octet-stream", (_request, payload, done) =>
    done(null, payload),
  );
  app.post(
    "/api/v1/addons/:id/uploads",
    { config: { scope: "admin" }, schema: UPLOAD_SCHEMA },
    async (request, reply) => {
      const { id } = request.params;
      const result = await storeUpload(ctx, id, request.body as Readable, request.query.name);
      ctx.addons.host.notify(id, "upload.received", result);
      ctx.logger.info("addon upload received", { addon: id, name: result.name, size: result.size });
      return reply.status(201).send({ name: result.name, size: result.size });
    },
  );
}

async function storeUpload(ctx: CoreContext, id: string, body: Readable, name: string | undefined) {
  const maxMb = uploadLimit(ctx, id);
  const dir = join(ctx.addons.store.dataDirOf(id), "uploads");
  return receive(body, dir, safeName(name), maxMb);
}

/** Grenze aus `permissions.upload.maxMb`; ohne Berechtigung 403, ohne laufendes Addon 503 */
function uploadLimit(ctx: CoreContext, id: string): number {
  const addon = ctx.addons.store.get(id);
  const maxMb = addon.manifest.permissions?.upload?.maxMb;
  if (!maxMb) throw new AddonError("upload-not-permitted", `${id} does not accept uploads`, { id });
  if (!ctx.addons.host.routes(id))
    throw new AddonError("addon-not-running", `Addon ${id} is not running`, { id });
  return maxMb;
}

/** Nur der Dateiname: Buchstaben, Ziffern, `.`, `_` und `-`, nicht mit `.` am Anfang */
export function safeName(name: string | undefined): string {
  const base = (name ?? "").split(/[/\\]/).pop() ?? "";
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 100);
  return cleaned === "" || cleaned.startsWith(".") ? FALLBACK_NAME : cleaned;
}

/**
 * Schreibt den Body nach `<dir>/<name>` (über eine Teildatei). Über der Grenze wird der Rest nur
 * noch gelesen und verworfen: Ein abgebrochener Request-Stream ließe auch die Antwort 413 hängen.
 */
async function receive(body: Readable, dir: string, name: string, maxMb: number) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = join(dir, `.part-${randomBytes(4).toString("hex")}`);
  const file = createWriteStream(tmp, { mode: 0o600 });
  try {
    const size = await copyLimited(body, file, maxMb * MB);
    if (size > maxMb * MB)
      throw new HttpError(413, "too-large", `Upload exceeds ${maxMb} MB`, { maxMb });
    const path = join(dir, name);
    await rename(tmp, path);
    return { path, name, size };
  } catch (err) {
    file.destroy();
    await rm(tmp, { force: true });
    throw err;
  }
}

/** Liefert die gelesene Größe; geschrieben wird nur bis `max` */
async function copyLimited(body: Readable, file: WriteStream, max: number): Promise<number> {
  let size = 0;
  for await (const chunk of body as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= max && !file.write(chunk)) await once(file, "drain");
  }
  file.end();
  await finished(file);
  return size;
}
