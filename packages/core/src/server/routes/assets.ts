// /api/v1/assets: Geräte an Verbindungen lesen (read), anlegen, ändern, „Schalten erlauben“ und
// entfernen (admin); Ausblick eines Verbrauchers bzw. Speichers im Modus Smart (read)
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
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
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
