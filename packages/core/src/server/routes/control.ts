// /api/v1/control (Settings, Entscheidungs-Log) und /api/v1/consumers (Zustand, Modus, Parameter,
// Prioritäten)
import {
  ConsumerDetail,
  ConsumerList,
  ConsumerModeBody,
  ConsumerOrderBody,
  ConsumerParams,
  ConsumerSettingsBody,
  ConsumerStatus,
  ControlSettings,
  ControlSettingsBody,
  DecisionList,
  DecisionQuery,
  ErrorResponse,
  ShadowStatus,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import { grantParam } from "../plugins/auth.js";
import type { App } from "../types.js";

const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  422: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
};
const READ = { scope: "read" } as const;
const CONTROL = { scope: "control" } as const;
const ADMIN = { scope: "admin" } as const;

export function controlRoutes(app: App, ctx: CoreContext): void {
  settingsRoutes(app, ctx);
  const schema = {
    tags: ["control"],
    querystring: DecisionQuery,
    response: { 200: DecisionList, ...errors },
  };
  app.get("/api/v1/control/decisions", { config: READ, schema }, async (request) => ({
    entries: ctx.control.decisions(request.query),
  }));
  consumerReadRoutes(app, ctx);
  consumerWriteRoutes(app, ctx);
}

function settingsRoutes(app: App, ctx: CoreContext): void {
  const shadowSchema = { tags: ["control"], response: { 200: ShadowStatus, ...errors } };
  app.get("/api/v1/control/shadow", { config: READ, schema: shadowSchema }, async () =>
    ctx.control.shadow(),
  );
  const schema = { tags: ["control"], response: { 200: ControlSettings, ...errors } };
  app.get("/api/v1/control/settings", { config: ADMIN, schema }, async () =>
    ctx.control.settings(),
  );
  const putSchema = { ...schema, body: ControlSettingsBody };
  app.put("/api/v1/control/settings", { config: ADMIN, schema: putSchema }, async (request) =>
    ctx.control.saveSettings(request.body),
  );
}

function consumerReadRoutes(app: App, ctx: CoreContext): void {
  const listSchema = { tags: ["consumers"], response: { 200: ConsumerList, ...errors } };
  app.get("/api/v1/consumers", { config: READ, schema: listSchema }, async () =>
    ctx.control.consumers(),
  );
  const orderSchema = { ...listSchema, body: ConsumerOrderBody };
  app.put("/api/v1/consumers/order", { config: ADMIN, schema: orderSchema }, async (request) =>
    ctx.control.setOrder(request.body.order),
  );
  const detailSchema = {
    tags: ["consumers"],
    params: ConsumerParams,
    response: { 200: ConsumerDetail, ...errors },
  };
  app.get("/api/v1/consumers/:id", { config: READ, schema: detailSchema }, async (request) =>
    ctx.control.consumer(request.params.id),
  );
}

/** Modus mit Stufe `control`, Regelparameter mit `admin` */
function consumerWriteRoutes(app: App, ctx: CoreContext): void {
  const params = { tags: ["consumers"], params: ConsumerParams };
  const modeSchema = {
    ...params,
    body: ConsumerModeBody,
    response: { 200: ConsumerStatus, ...errors },
  };
  // User-Sitzungen mit Freigabe für den Verbraucher (Knoten-ID = ID des Geräts)
  const config = { ...CONTROL, grant: grantParam("id") };
  app.put("/api/v1/consumers/:id/mode", { config, schema: modeSchema }, async (request) =>
    ctx.control.setMode(request.params.id, request.body.mode, request.auth.actor?.by),
  );
  const schema = {
    ...params,
    body: ConsumerSettingsBody,
    response: { 200: ConsumerDetail, ...errors },
  };
  app.put("/api/v1/consumers/:id", { config: ADMIN, schema }, async (request) =>
    ctx.control.saveConsumerSettings(request.params.id, request.body.settings),
  );
}
