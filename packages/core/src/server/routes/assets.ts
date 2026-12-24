// /api/v1/assets: Geräte an Verbindungen lesen (read), anlegen, ändern, „Schalten erlauben“ und
// entfernen (admin); Ausblick eines Verbrauchers bzw. Speichers im Modus Smart (read) und seine
// Vorschau mit Entwürfen der Strategien (admin bzw. User mit Freigabe, wie beim Speichern eines Ziels)
import {
  Asset,
  AssetList,
  AssetOutlook,
  AssetParams,
  AssetsCreateBody,
  AssetSwitchableBody,
  AssetUpdateBody,
  ErrorResponse,
  OkResponse,
  OutlookPreviewBody,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import { grantParam } from "../plugins/auth.js";
import type { App } from "../types.js";

const TAGS = ["assets"];
const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
  422: ErrorResponse,
};
const READ = { scope: "read" } as const;
const ADMIN = { scope: "admin" } as const;
const params = { tags: TAGS, params: AssetParams };

export function assetRoutes(app: App, ctx: CoreContext): void {
  readRoutes(app, ctx);
  createRoute(app, ctx);
  changeRoutes(app, ctx);
  deleteRoute(app, ctx);
}

function readRoutes(app: App, ctx: CoreContext): void {
  const listSchema = { tags: TAGS, response: { 200: AssetList, ...errors } };
  app.get("/api/v1/assets", { config: READ, schema: listSchema }, async () => ({
    assets: ctx.assets.list(),
  }));
  const getSchema = { ...params, response: { 200: Asset, ...errors } };
  app.get("/api/v1/assets/:id", { config: READ, schema: getSchema }, async (request) =>
    ctx.assets.get(request.params.id),
  );
  const outlookSchema = {
    ...params,
    description:
      "Behaviour in mode smart: reason, switch-on threshold, permission and the planned times of the strategies for the next 24 h; 422 for devices other than consumers and storages",
    response: { 200: AssetOutlook, ...errors },
  };
  app.get("/api/v1/assets/:id/outlook", { config: READ, schema: outlookSchema }, async (request) =>
    ctx.outlook.outlook(request.params.id),
  );
  previewRoute(app, ctx);
}

/** Vorschau mit Entwürfen: bis zu drei RPCs ohne Cache, daher Scope wie beim Speichern eines Ziels */
function previewRoute(app: App, ctx: CoreContext): void {
  const schema = {
    ...params,
    description:
      "Outlook with drafts of strategy targets (key <addon>/<id>, otherwise the saved target): planned times, prices, PV forecast and expected power for the next 24 h, regardless of the switching permission; nothing is saved",
    body: OutlookPreviewBody,
    response: { 200: AssetOutlook, ...errors },
  };
  // User-Sitzungen mit Freigabe für das Gerät
  const config = { ...ADMIN, grant: grantParam("id") };
  app.post("/api/v1/assets/:id/outlook/preview", { config, schema }, async (request) =>
    ctx.outlook.preview(request.params.id, request.body.targets),
  );
}

function createRoute(app: App, ctx: CoreContext): void {
  const schema = {
    tags: TAGS,
    description: "Create devices on an existing or a new connection in one transaction",
    body: AssetsCreateBody,
    response: { 201: AssetList, 502: ErrorResponse, 503: ErrorResponse, ...errors },
  };
  app.post("/api/v1/assets", { config: ADMIN, schema }, async (request, reply) =>
    reply.status(201).send({ assets: await ctx.assets.create(request.body) }),
  );
}

function changeRoutes(app: App, ctx: CoreContext): void {
  const updateSchema = { ...params, body: AssetUpdateBody, response: { 200: Asset, ...errors } };
  app.put("/api/v1/assets/:id", { config: ADMIN, schema: updateSchema }, async (request) =>
    ctx.assets.update(request.params.id, request.body),
  );
  const switchSchema = {
    ...params,
    description: "Allow or forbid switching; forbidding sets the mode to off without a command",
    body: AssetSwitchableBody,
    response: { 200: Asset, ...errors },
  };
  app.put("/api/v1/assets/:id/switchable", { config: ADMIN, schema: switchSchema }, async (req) =>
    ctx.assets.setSwitchable(req.params.id, req.body.switchable),
  );
}

function deleteRoute(app: App, ctx: CoreContext): void {
  const deleteSchema = {
    ...params,
    description: "Remove a device; removing the last device of a connection removes it too",
    response: { 200: OkResponse, ...errors },
  };
  app.delete("/api/v1/assets/:id", { config: ADMIN, schema: deleteSchema }, async (request) => {
    await ctx.assets.remove(request.params.id);
    return { ok: true as const };
  });
}
