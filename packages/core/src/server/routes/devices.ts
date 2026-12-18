// /api/v1/devices, /api/v1/device-types, /api/v1/capabilities: Geräte, Test, Befehle
import {
  CapabilityList,
  CommandBody,
  CommandResult,
  DeviceConfig,
  DeviceCreateBody,
  DeviceDetail,
  DeviceInfo,
  DeviceList,
  DeviceParams,
  DeviceTestBody,
  DeviceTestResult,
  DeviceTypeList,
  DeviceUpdateBody,
  ErrorResponse,
  OkResponse,
} from "@voltgate/sdk/schema";
import type { FastifyRequest } from "fastify";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["devices"];
const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  422: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
  503: ErrorResponse,
};
const READ = { scope: "read" } as const;
const CONTROL = { scope: "control" } as const;
const ADMIN = { scope: "admin" } as const;
const params = { tags: TAGS, params: DeviceParams };

export function deviceRoutes(app: App, ctx: CoreContext): void {
  catalogRoutes(app, ctx);
  readRoutes(app, ctx);
  writeRoutes(app, ctx);
  actionRoutes(app, ctx);
}

function catalogRoutes(app: App, ctx: CoreContext): void {
  const typesSchema = { tags: TAGS, response: { 200: DeviceTypeList, ...errors } };
  app.get("/api/v1/device-types", { config: READ, schema: typesSchema }, async () => ({
    types: ctx.devices.types(),
  }));
  const capabilitiesSchema = { tags: TAGS, response: { 200: CapabilityList, ...errors } };
  app.get("/api/v1/capabilities", { config: READ, schema: capabilitiesSchema }, async () => ({
    capabilities: ctx.devices.registry.list(),
  }));
}

function readRoutes(app: App, ctx: CoreContext): void {
  const listSchema = { tags: TAGS, response: { 200: DeviceList, ...errors } };
  app.get("/api/v1/devices", { config: READ, schema: listSchema }, async () => ({
    devices: ctx.devices.list(),
  }));
  const detailSchema = { ...params, response: { 200: DeviceDetail, ...errors } };
  app.get("/api/v1/devices/:id", { config: READ, schema: detailSchema }, async (request) =>
    ctx.devices.detail(request.params.id),
  );
  const configSchema = { ...params, response: { 200: DeviceConfig, ...errors } };
  app.get("/api/v1/devices/:id/config", { config: ADMIN, schema: configSchema }, async (request) =>
    ctx.devices.config(request.params.id),
  );
}

function writeRoutes(app: App, ctx: CoreContext): void {
  const createSchema = {
    tags: TAGS,
    body: DeviceCreateBody,
    response: { 201: DeviceInfo, ...errors },
  };
  app.post("/api/v1/devices", { config: ADMIN, schema: createSchema }, async (request, reply) =>
    reply.status(201).send(await ctx.devices.create(request.body)),
  );
  updateRoute(app, ctx);
  deleteRoute(app, ctx);
}

/**
 * Erst alles prüfen (422), dann die Funktionen der Geräte (409), dann bei verlorenem Schalten die
 * Erlaubnis entziehen, zuletzt speichern; scheitert das Speichern, bleibt der sichere Zustand
 */
function updateRoute(app: App, ctx: CoreContext): void {
  const updateSchema = {
    ...params,
    description: "Change a connection; provides/model only after a successful new test",
    body: DeviceUpdateBody,
    response: { 200: DeviceInfo, ...errors },
  };
  app.put("/api/v1/devices/:id", { config: ADMIN, schema: updateSchema }, async (request) => {
    const prepared = ctx.devices.prepareUpdate(request.params.id, request.body);
    if (request.body.provides)
      ctx.assets.applyProvides(request.params.id, prepared.before, prepared.after);
    return ctx.devices.commitUpdate(prepared);
  });
}

function deleteRoute(app: App, ctx: CoreContext): void {
  const deleteSchema = {
    ...params,
    description: "Remove a connection together with its devices",
    response: { 200: OkResponse, ...errors },
  };
  app.delete("/api/v1/devices/:id", { config: ADMIN, schema: deleteSchema }, async (request) => {
    await ctx.assets.removeDevice(request.params.id);
    return { ok: true as const };
  });
}

function actionRoutes(app: App, ctx: CoreContext): void {
  const testSchema = {
    tags: TAGS,
    description: "Test a config without saving it; an inactive addon is enabled first",
    body: DeviceTestBody,
    response: { 200: DeviceTestResult, ...errors },
  };
  app.post("/api/v1/devices/test", { config: ADMIN, schema: testSchema }, async (request) =>
    ctx.devices.test(request.body),
  );
  commandRoute(app, ctx);
}

function commandRoute(app: App, ctx: CoreContext): void {
  const commandSchema = {
    ...params,
    description: "Execute a command; answers when the device reports the new state (max. 15 s)",
    body: CommandBody,
    response: { 200: CommandResult, 502: ErrorResponse, 504: ErrorResponse, ...errors },
  };
  // User-Sitzungen nur für steuernde Befehle an Geräten mit Freigabe
  const grant = (request: FastifyRequest) => {
    const { id } = request.params as { id: string };
    return ctx.assets.ownersOf(id, (request.body as CommandBody).capability);
  };
  app.post(
    "/api/v1/devices/:id/commands",
    { config: { ...CONTROL, grant }, schema: commandSchema },
    async (request) => ctx.devices.command(request.params.id, request.body),
  );
}
