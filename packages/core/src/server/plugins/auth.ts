// Stufe jeder Anfrage ermitteln; `config.scope` schützt die Routen. User-Sitzungen kommen an Routen
// mit `config.grant` auch mit niedrigerer Stufe durch, wenn sie eines der Geräte schalten dürfen.
// Geprüft wird vor dem Lesen des Bodys; nur `grant` wartet auf geprüfte Parameter und Body.
// Nach einem Startpasswort ist jede schreibende Anfrage gesperrt (außer `config.passwordChange`).
import { canSwitch, type SwitchAsset } from "@voltgate/sdk";
import { HttpError } from "@voltgate/sdk/internal";
import type { FastifyRequest, FastifySchema, RouteOptions } from "fastify";
import type { AuthService } from "../../auth/service.js";
import { scopeAllows } from "../../auth/scopes.js";
import { SESSION_COOKIE } from "../../auth/sessions.js";
import type { App, GrantTargets, RouteAccess } from "../types.js";
import { bearerToken } from "./origin.js";

/** Gerät zu einer ID (unbekannt → nicht schaltbar) */
export type AssetLookup = (id: string) => SwitchAsset | undefined;

const READ_METHODS = new Set(["GET", "HEAD"]);

export function registerAuth(app: App, auth: AuthService, assets: AssetLookup): void {
  app.decorateRequest("auth", null as never);
  app.addHook("onRequest", async (request) => {
    request.auth = auth.resolve(credentials(request));
  });
  app.addHook("onRoute", (route) => protectRoute(route, assets));
}

function credentials(request: FastifyRequest) {
  return { session: request.cookies[SESSION_COOKIE], bearer: bearerToken(request) };
}

/**
 * 403 `password-change-required` bei schreibenden Anfragen nach einem Startpasswort; durch bei
 * ausreichender Stufe oder (User-Sitzung, `grant`) bei einem schaltbaren Gerät; sonst 401 ohne
 * Anmeldung, 403 `not-granted` an Routen mit `grant`, 403 `forbidden` sonst
 */
export function checkScope(
  request: FastifyRequest,
  access: RouteAccess,
  assets?: AssetLookup,
): void {
  const { auth } = request;
  if (auth.mustChange && !READ_METHODS.has(request.method) && !access.passwordChange) {
    throw new HttpError(403, "password-change-required", "Set a new password first");
  }
  if (scopeAllows(auth.scope, access.scope)) return;
  if (!auth.authenticated) throw new HttpError(401, "unauthorized", "Login required");
  if (!access.grant || !auth.user) {
    throw new HttpError(403, "forbidden", `Scope ${access.scope} required`);
  }
  if (!auth.mustChange && grantedOne(request, access, assets)) return;
  throw new HttpError(403, "not-granted", "Device not granted for switching");
}

function grantedOne(request: FastifyRequest, access: RouteAccess, assets?: AssetLookup): boolean {
  const ids = access.grant?.(request) ?? [];
  return ids.some((id) => {
    const asset = assets?.(id);
    return asset !== undefined && canSwitch(request.auth, asset);
  });
}

/** Jede Route unter /api/ muss `config.scope` angeben; die Stufe steht auch in OpenAPI */
function protectRoute(route: RouteOptions, assets: AssetLookup): void {
  if (!route.url.startsWith("/api/")) return;
  const config = route.config;
  const scope = config?.scope;
  if (!scope) throw new Error(`Route ${String(route.method)} ${route.url} ohne config.scope`);
  if (scope === "public") return;
  const access: RouteAccess = { ...config, scope };
  // `grant` liest Parameter und Body: für User-Sitzungen erst nach der Validierung (preHandler)
  const deferred = (request: FastifyRequest) =>
    access.grant !== undefined && request.auth.user !== null && !request.auth.mustChange;
  const check = (late: boolean) => async (request: FastifyRequest) => {
    if (deferred(request) === late) checkScope(request, access, assets);
  };
  route.onRequest = [...toArray(route.onRequest), check(false)];
  if (access.grant) route.preHandler = [check(true), ...toArray(route.preHandler)];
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

/** `grant` für Routen, deren Pfad-Parameter `name` die ID des Geräts ist */
export function grantParam(name: string): GrantTargets {
  return (request) => [String((request.params as Record<string, unknown>)[name])];
}

/** Benutzer der Sitzung; 401 ohne Sitzung (anonym oder Token) */
export function requireUser(request: FastifyRequest) {
  const { user } = request.auth;
  if (!user) throw new HttpError(401, "unauthorized", "Login with a user session required");
  return user;
}
