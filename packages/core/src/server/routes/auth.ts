// /api/v1/auth: Setup, Login, Logout, Passwort und API-Tokens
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
import { ADMIN_ID } from "../../auth/service.js";
import { SESSION_COOKIE, SESSION_TTL_MS } from "../../auth/sessions.js";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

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
}

function setupRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, body: SetupBody, response: { 200: OkResponse, ...errors } };
  app.post("/api/v1/auth/setup", { config: PUBLIC, schema }, async (request, reply) => {
    const token = await ctx.auth.setup(request.body.password);
    ctx.logger.info("admin password set");
    return setSession(request, reply, token);
  });
}

function loginRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, body: LoginBody, response: { 200: OkResponse, ...errors } };
  app.post("/api/v1/auth/login", { config: PUBLIC, schema }, async (request, reply) => {
    const token = await ctx.auth.login(request.body.password, request.ip);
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

function passwordRoute(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, body: PasswordChangeBody, response: { 200: OkResponse, ...errors } };
  app.put("/api/v1/auth/password", { config: ADMIN, schema }, async (request, reply) => {
    const { current, password } = request.body;
    const token = await ctx.auth.changePassword(current, password, request.ip);
    ctx.logger.info("admin password changed");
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
      const created = ctx.auth.tokens.create(ADMIN_ID, name, scope);
      ctx.logger.info("api token created", { name, scope });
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
    ctx.logger.info("api token revoked", { id: request.params.id });
    return { ok: true as const };
  });
}

function setSession(request: FastifyRequest, reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "strict",
    secure: request.protocol === "https",
    maxAge: SESSION_TTL_MS / 1000,
  });
  return { ok: true as const };
}
