// Statische Dateien: Shell (index.html mit Import Map), geteilte Module unter /vendor, Addon-Dateien
import fastifyStatic from "@fastify/static";
import { isSafeRelativePath } from "@voltgate/sdk/internal";
import type { FastifyReply } from "fastify";
import { createReadStream, existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { importMap, injectImportMap } from "../addons/import-map.js";
import type { CoreContext } from "../context.js";
import { VERSION } from "../version.js";
import type { App } from "./types.js";

const IMMUTABLE = "public, max-age=31536000, immutable";

const MIME: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/** Datei unter `root` senden; unsichere Pfade, Ordner und fehlende Dateien ergeben 404 */
function sendFile(reply: FastifyReply, root: string, path: string, cache: string) {
  const file = join(root, path);
  if (!isSafeRelativePath(path) || !existsSync(file) || !statSync(file).isFile())
    return reply.status(404).send({ code: "not-found", message: `${path} not found` });
  return reply
    .header("cache-control", cache)
    .type(MIME[extname(file)] ?? "application/octet-stream")
    .send(createReadStream(file));
}

/** Dateien aktiver Addons unter `/addons/<id>/<version>/…`; eine andere Version gibt es nicht */
export function registerAddonFiles(app: App, ctx: CoreContext): void {
  app.get<{ Params: { id: string; version: string; "*": string } }>(
    "/addons/:id/:version/*",
    async (request, reply) => {
      const { id, version, "*": path } = request.params;
      const addon = ctx.addons.store.list().find((each) => each.manifest.id === id);
      if (!addon?.enabled || addon.manifest.version !== version)
        return reply
          .status(404)
          .send({ code: "not-found", message: `${id}@${version} not active` });
      return sendFile(reply, addon.dir, path, IMMUTABLE);
    },
  );
}

/** Geteilte Module der Import Map; die Version im Pfad macht sie unveränderlich */
export function registerVendor(app: App, vendorDir: string): void {
  app.get<{ Params: { version: string; "*": string } }>(
    "/vendor/:version/*",
    async (request, reply) => {
      if (request.params.version !== VERSION)
        return reply.status(404).send({ code: "not-found", message: "unknown vendor version" });
      return sendFile(reply, vendorDir, request.params["*"], IMMUTABLE);
    },
  );
}

/** Shell aus `shellDir`: index.html mit aktueller Import Map ohne Cache, Assets unveränderlich */
export async function registerShell(app: App, ctx: CoreContext): Promise<void> {
  const shellDir = ctx.config.shellDir;
  if (!existsSync(shellDir)) return;
  await app.register(fastifyStatic, {
    root: shellDir,
    wildcard: true,
    index: false,
    setHeaders: (reply, path) =>
      void reply.header("cache-control", path.includes("/assets/") ? IMMUTABLE : "no-cache"),
  });
  const template = await readFile(join(shellDir, "index.html"), "utf8");
  const index = async (_request: unknown, reply: FastifyReply) =>
    reply
      .header("cache-control", "no-cache")
      .type("text/html; charset=utf-8")
      .send(injectImportMap(template, currentImportMap(ctx)));
  app.get("/", index);
  app.get("/index.html", index);
}

export function currentImportMap(ctx: CoreContext) {
  const active = ctx.addons.store
    .list()
    .filter((addon) => addon.enabled)
    .map((addon) => ({ id: addon.manifest.id, version: addon.manifest.version }));
  return importMap(active, VERSION);
}
