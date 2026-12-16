// /api/v1/catalogs (Kataloge mit Signaturstatus) und /api/v1/marketplace (Suche, Plan, Installation),
// dazu Update und Kanal eines installierten Addons
import {
  AddonChannelBody,
  AddonInfo,
  AddonParams,
  AddonUpdateBody,
  CatalogAddBody,
  CatalogInfo,
  CatalogList,
  CatalogParams,
  ErrorResponse,
  InstallPlan,
  MarketplaceInstallBody,
  MarketplaceDeviceTypeList,
  MarketplaceInstallResult,
  MarketplaceList,
  MarketplacePlanBody,
  MarketplaceQuery,
  OkResponse,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  422: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
  502: ErrorResponse,
};
const READ = { scope: "read" } as const;
const ADMIN = { scope: "admin" } as const;

export function marketplaceRoutes(app: App, ctx: CoreContext): void {
  catalogRoutes(app, ctx);
  searchRoutes(app, ctx);
  addonUpdateRoutes(app, ctx);
}

function catalogRoutes(app: App, ctx: CoreContext): void {
  const tags = ["catalogs"];
  const list = { tags, response: { 200: CatalogList, ...errors } };
  app.get("/api/v1/catalogs", { config: READ, schema: list }, async () => ({
    catalogs: ctx.marketplace.catalogs(),
  }));
  app.post("/api/v1/catalogs/refresh", { config: ADMIN, schema: list }, async () => ({
    catalogs: await ctx.marketplace.refresh(),
  }));
  const add = { tags, body: CatalogAddBody, response: { 201: CatalogInfo, ...errors } };
  app.post("/api/v1/catalogs", { config: ADMIN, schema: add }, async (request, reply) =>
    reply.status(201).send(await ctx.marketplace.addCatalog(request.body)),
  );
  const remove = { tags, params: CatalogParams, response: { 200: OkResponse, ...errors } };
  app.delete("/api/v1/catalogs/:id", { config: ADMIN, schema: remove }, async (request) => {
    ctx.marketplace.removeCatalog(request.params.id);
    return { ok: true as const };
  });
}

const MARKETPLACE_TAGS = ["marketplace"];

function searchRoutes(app: App, ctx: CoreContext): void {
  const list = {
    ...{ tags: MARKETPLACE_TAGS, querystring: MarketplaceQuery },
    response: { 200: MarketplaceList, ...errors },
  };
  app.get("/api/v1/marketplace", { config: READ, schema: list }, async (request) => ({
    entries: await ctx.marketplace.entries(request.query),
  }));
  const deviceTypes = {
    ...{ tags: MARKETPLACE_TAGS, description: "Device types of installable catalog addons" },
    response: { 200: MarketplaceDeviceTypeList, ...errors },
  };
  app.get("/api/v1/marketplace/device-types", { config: READ, schema: deviceTypes }, () =>
    ctx.marketplace.deviceTypes(),
  );
  installRoutes(app, ctx);
}

function installRoutes(app: App, ctx: CoreContext): void {
  const tags = MARKETPLACE_TAGS;
  const plan = { tags, body: MarketplacePlanBody, response: { 200: InstallPlan, ...errors } };
  app.post("/api/v1/marketplace/plan", { config: ADMIN, schema: plan }, async (request) => ({
    steps: await ctx.marketplace.plan(request.body.id, request.body.channel),
  }));
  const install = {
    ...{ tags, body: MarketplaceInstallBody },
    response: { 200: MarketplaceInstallResult, ...errors },
  };
  app.post("/api/v1/marketplace/install", { config: ADMIN, schema: install }, async (request) => {
    const { id, channel, confirm } = request.body;
    return { installed: await ctx.marketplace.install(id, channel, confirm) };
  });
}

function addonUpdateRoutes(app: App, ctx: CoreContext): void {
  const tags = ["addons"];
  const update = {
    ...{ tags, params: AddonParams, body: AddonUpdateBody },
    response: { 200: MarketplaceInstallResult, ...errors },
  };
  app.post("/api/v1/addons/:id/update", { config: ADMIN, schema: update }, async (request) => ({
    installed: await ctx.marketplace.update(request.params.id, request.body.confirm),
  }));
  const channel = {
    ...{ tags, params: AddonParams, body: AddonChannelBody },
    response: { 200: AddonInfo, ...errors },
  };
  app.put("/api/v1/addons/:id/channel", { config: ADMIN, schema: channel }, async (request) =>
    ctx.marketplace.setChannel(request.params.id, request.body.channel),
  );
}
