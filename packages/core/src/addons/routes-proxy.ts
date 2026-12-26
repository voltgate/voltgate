// /api/v1/addons/<id>/routes/*: Anfrage als RPC `http.request` an das Addon; Stufe pro Route vom Addon
import {
  errorMessage,
  HttpError,
  requireRoute,
  type RouteMatch,
  RpcError,
} from "@voltgate/sdk/internal";
import type { RouteDecl, RouteMethod } from "@voltgate/sdk/schema";
import type { FastifyRequest } from "fastify";
import type { CoreContext } from "../context.js";
import { checkScope } from "../server/plugins/auth.js";
import type { App } from "../server/types.js";
import { redactPath } from "../server/fastify-logger.js";
import { AddonError } from "./errors.js";

const METHODS: RouteMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

type ProxyRequest = FastifyRequest<{ Params: { id: string; "*": string } }>;

/** Freigegebene Addon-Route je Anfrage, vom `onRequest`-Hook für den Handler */
type Matches = WeakMap<FastifyRequest, RouteMatch<RouteDecl>>;

/**
 * `config.scope` ist `public`, weil die nötige Stufe erst aus den Routen des Addons folgt; die
 * Prüfung macht der `onRequest`-Hook mit `checkScope`, bevor der Body gelesen wird.
 */
export function routesProxy(app: App, ctx: CoreContext): void {
  const matches: Matches = new WeakMap();
  app.route({
    method: METHODS,
    url: "/api/v1/addons/:id/routes/*",
    config: { scope: "public" },
    schema: {
      tags: ["addons"],
      // Ohne Schema für Antwort und Parameter: Status und Body bestimmt das Addon; TypeBox
      // übersetzt den Schlüssel `*` in einen ungültigen regulären Ausdruck
      description: "Routes declared by the addon (scope per route, JSON body up to 1 MB)",
    },
    onRequest: async (request) => {
      matches.set(request, authorizedRoute(ctx, request as ProxyRequest));
    },
    handler: async (request, reply) => {
      const response = await forward(ctx, request as ProxyRequest, matches);
      return reply.status(response.status).send(response.body ?? null);
    },
  });
}

const pathOf = (request: ProxyRequest) => `/${request.params["*"]}`;

/** Addon-Routen haben nie `grant`: `control`-Routen bleiben für User gesperrt */
function authorizedRoute(ctx: CoreContext, request: ProxyRequest): RouteMatch<RouteDecl> {
  const routes = runningRoutes(ctx, request.params.id);
  const match = requireRoute(routes, request.method, pathOf(request));
  checkScope(request, { scope: match.route.scope });
  return match;
}

async function forward(ctx: CoreContext, request: ProxyRequest, matches: Matches) {
  const match = matches.get(request);
  if (!match) throw new Error("Addon-Route ohne Prüfung der Stufe");
  const { route, params } = match;
  const { id } = request.params;
  const path = pathOf(request);
  const { body } = request;
  const forwarded = { method: route.method, route: route.path, path, params, body };
  try {
    return await ctx.addons.host.request(id, { ...forwarded, query: queryOf(request) });
  } catch (err) {
    throw addonFailure(ctx, id, request, err);
  }
}

/** Routen des laufenden Addons; nicht installiert → 404, nicht laufend → 503 */
function runningRoutes(ctx: CoreContext, id: string) {
  ctx.addons.store.get(id);
  const routes = ctx.addons.host.routes(id);
  if (!routes) throw new AddonError("addon-not-running", `Addon ${id} is not running`, { id });
  return routes;
}

/** Query als Text-Werte (wiederholte Parameter als Komma-Liste) */
function queryOf(request: FastifyRequest): Record<string, string> {
  const entries = Object.entries(request.query as Record<string, unknown>);
  return Object.fromEntries(entries.map(([key, value]) => [key, String(value)]));
}

/** Unerwartete Fehler des Addons stehen im Log, der Client erhält eine allgemeine Meldung */
function addonFailure(ctx: CoreContext, id: string, request: FastifyRequest, err: unknown): Error {
  if (err instanceof RpcError && err.code === "internal") {
    ctx.logger.error("addon request failed", {
      addon: id,
      path: redactPath(request.url),
      error: errorMessage(err),
    });
    return new HttpError(502, "addon-error", `Addon ${id} failed to handle the request`, { id });
  }
  return err instanceof Error ? err : new Error(errorMessage(err));
}
