// Stufe jeder Anfrage ermitteln; `requireScope` und `config.scope` schützen die Routen
import type { Scope } from "@voltgate/sdk/schema";
import { HttpError } from "@voltgate/sdk/internal";
import type { FastifyRequest, FastifySchema, RouteOptions } from "fastify";
import type { AuthService } from "../../auth/service.js";
import { scopeAllows } from "../../auth/scopes.js";
import { SESSION_COOKIE } from "../../auth/sessions.js";
import type { App } from "../types.js";
import { bearerToken } from "./origin.js";

export function registerAuth(app: App, auth: AuthService): void {
  app.decorateRequest("auth", null as never);
  app.addHook("onRequest", async (request) => {
    request.auth = auth.resolve(credentials(request));
  });
  app.decorate("requireScope", (scope: Scope) => async (request: FastifyRequest) => {
    checkScope(request, scope);
  });
  app.addHook("onRoute", (route) => protectRoute(app, route));
}

function credentials(request: FastifyRequest) {
  return { session: request.cookies[SESSION_COOKIE], bearer: bearerToken(request) };
}

/** 401 ohne gültige Anmeldung, 403 bei zu niedriger Stufe */
export function checkScope(request: FastifyRequest, scope: Scope): void {
  if (scopeAllows(request.auth.scope, scope)) return;
  if (!request.auth.authenticated) throw new HttpError(401, "unauthorized", "Login required");
  throw new HttpError(403, "forbidden", `Scope ${scope} required`);
}

/** Jede Route unter /api/ muss `config.scope` angeben; die Stufe steht auch in OpenAPI */
function protectRoute(app: App, route: RouteOptions): void {
  if (!route.url.startsWith("/api/")) return;
  const scope = route.config?.scope;
  if (!scope) throw new Error(`Route ${String(route.method)} ${route.url} ohne config.scope`);
  if (scope === "public") return;
  route.preHandler = [app.requireScope(scope), ...toArray(route.preHandler)];
  route.schema = {
    ...route.schema,
    security: SECURITY,
    "x-voltgate-scope": scope,
  } as FastifySchema;
}

const SECURITY: Record<string, string[]>[] = [{ cookieAuth: [] }, { bearerAuth: [] }];

function toArray<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}
