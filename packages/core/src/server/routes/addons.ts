// /api/v1/addons: Liste, ZIP-Installation (Stufe `local`), Aktivierung, Settings, Entfernen
import {
  AddonEnabledBody,
  AddonInfo,
  AddonInstallResult,
  AddonList,
  AddonParams,
  AddonSettings,
  AddonSettingsBody,
  ErrorResponse,
  OkResponse,
} from "@voltgate/sdk/schema";
import { readAddonZip, DEFAULT_LIMITS } from "../../addons/package.js";
import { routesProxy } from "../../addons/routes-proxy.js";
import { uploadRoutes } from "../../addons/uploads.js";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["addons"];
const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  422: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
};
const READ = { scope: "read" } as const;
const ADMIN = { scope: "admin" } as const;
const ZIP_TYPES = ["application/zip", "application/octet-stream"];

export function addonRoutes(app: App, ctx: CoreContext): void {
  readRoutes(app, ctx);
  writeRoutes(app, ctx);
  settingRoutes(app, ctx);
  void app.register(async (scoped: App) => installRoute(scoped, ctx));
  void app.register(async (scoped: App) => uploadRoutes(scoped, ctx));
  routesProxy(app, ctx);
}

function readRoutes(app: App, ctx: CoreContext): void {
  app.get(
    "/api/v1/addons",
    { config: READ, schema: { tags: TAGS, response: { 200: AddonList, ...errors } } },
    async () => ({
      addons: ctx.addons.list(),
    }),
  );
  const schema = { tags: TAGS, params: AddonParams, response: { 200: AddonInfo, ...errors } };
  app.get("/api/v1/addons/:id", { config: READ, schema }, async (request) =>
    ctx.addons.info(request.params.id),
  );
}

const INSTALL_SCHEMA = {
  tags: TAGS,
  description: "Install or update an addon from a ZIP file (body: application/zip). Tier `local`.",
  response: { 201: AddonInstallResult, 413: ErrorResponse, 415: ErrorResponse, ...errors },
};

/** ZIP als Body (`application/zip`), entpackt höchstens 20 MB */
function installRoute(app: App, ctx: CoreContext): void {
  const limit = { parseAs: "buffer" as const, bodyLimit: DEFAULT_LIMITS.maxBytes };
  app.addContentTypeParser(ZIP_TYPES, limit, (_req, body, done) => done(null, body));
  const options = { config: ADMIN, schema: INSTALL_SCHEMA, bodyLimit: DEFAULT_LIMITS.maxBytes };
  app.post("/api/v1/addons", options, async (request, reply) => {
    const pkg = readAddonZip(new Uint8Array(request.body as Buffer));
    const installed = { source: "upload", tier: "local", enabled: false } as const;
    return reply.status(201).send(await ctx.addons.install(pkg, installed));
  });
}

function writeRoutes(app: App, ctx: CoreContext): void {
  const params = { tags: TAGS, params: AddonParams };
  const enabledSchema = {
    ...params,
    body: AddonEnabledBody,
    response: { 200: AddonInfo, ...errors },
  };
  app.put("/api/v1/addons/:id/enabled", { config: ADMIN, schema: enabledSchema }, async (request) =>
    ctx.addons.setEnabled(request.params.id, request.body.enabled, request.body.confirm),
  );
  const deleteSchema = { ...params, response: { 200: OkResponse, ...errors } };
  app.delete("/api/v1/addons/:id", { config: ADMIN, schema: deleteSchema }, async (request) => {
    await ctx.addons.remove(request.params.id);
    return { ok: true as const };
  });
}

function settingRoutes(app: App, ctx: CoreContext): void {
  const getSchema = {
    tags: TAGS,
    params: AddonParams,
    response: { 200: AddonSettings, ...errors },
  };
  app.get("/api/v1/addons/:id/settings", { config: ADMIN, schema: getSchema }, async (request) =>
    ctx.addons.settings(request.params.id),
  );
  const putSchema = { ...getSchema, body: AddonSettingsBody };
  app.put("/api/v1/addons/:id/settings", { config: ADMIN, schema: putSchema }, async (request) =>
    ctx.addons.updateSettings(request.params.id, request.body.values),
  );
}
