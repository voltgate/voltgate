// /api/v1/users: Benutzer anlegen, ändern, Passwort zurücksetzen, löschen (nur Admin)
import {
  ErrorResponse,
  OkResponse,
  PasswordReset,
  UserCreateBody,
  UserCreated,
  UserGrantsBody,
  UserInfo,
  UserList,
  UserParams,
  UserUpdateBody,
} from "@voltgate/sdk/schema";
import type { FastifyRequest } from "fastify";
import type { Actor } from "../../auth/user-service.js";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["users"];
const ADMIN = { scope: "admin" } as const;
const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
  422: ErrorResponse,
};

export function userRoutes(app: App, ctx: CoreContext): void {
  const listSchema = { tags: TAGS, response: { 200: UserList, ...errors } };
  app.get("/api/v1/users", { config: ADMIN, schema: listSchema }, async () => ({
    users: ctx.auth.accounts.list(),
  }));
  createRoute(app, ctx);
  updateRoute(app, ctx);
  resetRoute(app, ctx);
  deleteRoute(app, ctx);
  grantsRoute(app, ctx);
}

/** Freigaben eines Users als ganze Liste (nur freigebbare Geräte) */
function grantsRoute(app: App, ctx: CoreContext): void {
  const schema = {
    ...{ tags: TAGS, params: UserParams, body: UserGrantsBody },
    response: { 200: UserInfo, ...errors },
  };
  app.put("/api/v1/users/:id/grants", { config: ADMIN, schema }, async (request) => {
    const isGrantable = (asset: string) => ctx.assets.isGrantable(asset);
    const { id } = request.params;
    return ctx.auth.accounts.setGrants(id, request.body.assets, actorOf(request), isGrantable);
  });
}

function createRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, body: UserCreateBody, response: { 201: UserCreated, ...errors } };
  app.post("/api/v1/users", { config: ADMIN, schema }, async (request, reply) => {
    const created = await ctx.auth.accounts.create(request.body, actorOf(request));
    return reply.status(201).send(created);
  });
}

function updateRoute(app: App, ctx: CoreContext): void {
  const schema = {
    ...{ tags: TAGS, params: UserParams, body: UserUpdateBody },
    response: { 200: UserInfo, ...errors },
  };
  app.put("/api/v1/users/:id", { config: ADMIN, schema }, async (request) =>
    ctx.auth.accounts.update(request.params.id, request.body, actorOf(request)),
  );
}

/** Neues Startpasswort (nur in dieser Antwort); beendet die Sitzungen des Benutzers */
function resetRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, params: UserParams, response: { 200: PasswordReset, ...errors } };
  app.post("/api/v1/users/:id/password", { config: ADMIN, schema }, async (request) => ({
    password: await ctx.auth.accounts.resetPassword(request.params.id, actorOf(request)),
  }));
}

function deleteRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, params: UserParams, response: { 200: OkResponse, ...errors } };
  app.delete("/api/v1/users/:id", { config: ADMIN, schema }, async (request) => {
    ctx.auth.accounts.remove(request.params.id, actorOf(request));
    return { ok: true as const };
  });
}

/** Urheber der Anfrage fürs Log (Routen mit Stufe `admin`: immer angemeldet) */
export function actorOf(request: FastifyRequest): Actor {
  return request.auth.actor ?? { userId: null, by: "?" };
}
