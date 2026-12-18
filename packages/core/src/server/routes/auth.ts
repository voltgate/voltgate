// /api/v1/auth: Setup, Login, Logout, Passwort, API-Tokens und eigene Sitzungen
import { HttpError } from "@voltgate/sdk/internal";
import {
  ErrorResponse,
  LoginBody,
  OkResponse,
  PasswordChangeBody,
  SetupBody,
  TokenCreateBody,
  TokenCreated,
  TokenList,
  TokenParams,
} from "@voltgate/sdk/schema";
import type { FastifyReply, FastifyRequest } from "fastify";
import { SESSION_COOKIE, SESSION_TTL_MS } from "../../auth/sessions.js";
import { parseUserAgent } from "../../auth/user-agent.js";
import type { CoreContext } from "../../context.js";
import { requireUser } from "../plugins/auth.js";
import type { App } from "../types.js";
import { sessionRoutes } from "./sessions.js";

const TAGS = ["auth"];
const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
  429: ErrorResponse,
};
const PUBLIC = { scope: "public" } as const;
const ADMIN = { scope: "admin" } as const;

export function authRoutes(app: App, ctx: CoreContext): void {
  setupRoute(app, ctx);
  loginRoute(app, ctx);
  logoutRoute(app, ctx);
  passwordRoute(app, ctx);
  tokenRoutes(app, ctx);
  sessionRoutes(app, ctx);
}

function setupRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, body: SetupBody, response: { 200: OkResponse, ...errors } };
  app.post("/api/v1/auth/setup", { config: PUBLIC, schema }, async (request, reply) => {
    const { token, user } = await ctx.auth.setup(request.body, metaOf(request));
    ctx.logger.info("admin created", { login: user.login });
    return setSession(request, reply, token);
  });
}

function loginRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, body: LoginBody, response: { 200: OkResponse, ...errors } };
  app.post("/api/v1/auth/login", { config: PUBLIC, schema }, async (request, reply) => {
    const { login, password } = request.body;
    const meta = metaOf(request);
    const { token, user } = await ctx.auth.login(login, password, request.ip, meta);
    ctx.logger.info("login", { login: user.login, ...meta });
    return setSession(request, reply, token);
  });
}

function logoutRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, response: { 200: OkResponse, ...errors } };
  app.post("/api/v1/auth/logout", { config: PUBLIC, schema }, async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) ctx.auth.sessions.delete(token);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true as const };
  });
}

/** Jeder Benutzer mit Sitzung; auch mit Startpasswort (dann ohne `current`) */
function passwordRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, body: PasswordChangeBody, response: { 200: OkResponse, ...errors } };
  const config = { scope: "read", passwordChange: true } as const;
  app.put("/api/v1/auth/password", { config, schema }, async (request, reply) => {
    const user = requireUser(request);
    const { current, password } = request.body;
    const { sessionId } = request.auth;
    const target = { userId: user.id, sessionId, client: request.ip };
    const token = await ctx.auth.changePassword(target, current, password);
    ctx.logger.info("password changed", { user: user.login });
    return setSession(request, reply, token);
  });
}

function tokenRoutes(app: App, ctx: CoreContext): void {
  const listSchema = { tags: TAGS, response: { 200: TokenList, ...errors } };
  app.get("/api/v1/auth/tokens", { config: ADMIN, schema: listSchema }, async () => ({
    tokens: ctx.auth.tokens.list(),
  }));
  createTokenRoute(app, ctx);
  revokeTokenRoute(app, ctx);
}

function createTokenRoute(app: App, ctx: CoreContext): void {
  const createSchema = {
    tags: TAGS,
    body: TokenCreateBody,
    response: { 201: TokenCreated, ...errors },
  };
  app.post(
    "/api/v1/auth/tokens",
    { config: ADMIN, schema: createSchema },
    async (request, reply) => {
      const { name, scope } = request.body;
      const createdBy = request.auth.user?.id ?? null;
      const created = ctx.auth.tokens.create(createdBy, name, scope);
      ctx.logger.info("api token created", { name, scope, by: request.auth.actor?.by });
      return reply.status(201).send(created);
    },
  );
}

function revokeTokenRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, params: TokenParams, response: { 200: OkResponse, ...errors } };
  app.delete("/api/v1/auth/tokens/:id", { config: ADMIN, schema }, async (request) => {
    if (!ctx.auth.tokens.revoke(request.params.id)) {
      throw new HttpError(404, "not-found", "Token not found");
    }
    ctx.logger.info("api token revoked", { id: request.params.id, by: request.auth.actor?.by });
    return { ok: true as const };
  });
}

/** Gerät und Browser aus dem User-Agent (nur diese, nie der rohe Wert) */
function metaOf(request: FastifyRequest) {
  return parseUserAgent(request.headers["user-agent"]);
}

export function setSession(request: FastifyRequest, reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure: request.protocol === "https",
    maxAge: SESSION_TTL_MS / 1000,
  });
  return { ok: true as const };
}
