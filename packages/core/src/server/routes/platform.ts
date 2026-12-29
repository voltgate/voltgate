// /api/v1/platform: verfügbare Version, Status des Updaters, Update anfordern (nur Admins)
import {
  ErrorResponse,
  PlatformInfo,
  PlatformQuery,
  PlatformUpdateBody,
  PlatformUpdateResponse,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["platform"];
const ADMIN = { scope: "admin" } as const;
const ERRORS = { 401: ErrorResponse, 403: ErrorResponse };
/** 409 läuft bereits bzw. nichts Neueres, 502 Release-Prüfung gescheitert, 503 nicht eingerichtet */
const UPDATE_ERRORS = { 409: ErrorResponse, 502: ErrorResponse, 503: ErrorResponse };

export function platformRoutes(app: App, ctx: CoreContext): void {
  infoRoute(app, ctx);
  updateRoute(app, ctx);
}

/** `?refresh=1` umgeht den Cache des Release-Abrufs */
function infoRoute(app: App, ctx: CoreContext): void {
  const infoSchema = {
    tags: TAGS,
    querystring: PlatformQuery,
    response: { 200: PlatformInfo, ...ERRORS },
  };
  app.get("/api/v1/platform", { config: ADMIN, schema: infoSchema }, async (request) =>
    ctx.platform.info(request.query.refresh === "1"),
  );
}

/** Body `{ version }`; URL und Prüfsumme holt der Root-Updater selbst aus dem signierten Release */
function updateRoute(app: App, ctx: CoreContext): void {
  const updateSchema = {
    tags: TAGS,
    body: PlatformUpdateBody,
    response: { 202: PlatformUpdateResponse, ...ERRORS, ...UPDATE_ERRORS },
  };
  app.post(
    "/api/v1/platform/update",
    { config: ADMIN, schema: updateSchema },
    async (request, reply) => {
      const id = await ctx.platform.requestUpdate(request.body.version);
      return reply.code(202).send({ id });
    },
  );
}
