// /api/v1/auth/sessions: eigene Sitzungen lesen und abmelden (einzeln oder alle anderen). Nur mit
// Sitzung eines Benutzers; Tokens und Anonyme bekommen 401. Abgemeldete Sitzungen schließen ihre
// WebSockets über `SessionStore.onEnded`.
import { HttpError } from "@voltgate/sdk/internal";
import {
  ErrorResponse,
  OkResponse,
  LoginSessionDeleteQuery,
  LoginSessionList,
  LoginSessionParams,
} from "@voltgate/sdk/schema";
import type { FastifyRequest } from "fastify";
import { SESSION_COOKIE } from "../../auth/sessions.js";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["auth"];
const READ = { scope: "read" } as const;
const errors = { 400: ErrorResponse, 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

export function sessionRoutes(app: App, ctx: CoreContext): void {
  const listSchema = { tags: TAGS, response: { 200: LoginSessionList, ...errors } };
  app.get("/api/v1/auth/sessions", { config: READ, schema: listSchema }, async (request) => {
    const { user, hash } = sessionOf(request);
    return { sessions: ctx.auth.sessions.list(user.id, hash) };
  });
  deleteOneRoute(app, ctx);
  deleteOthersRoute(app, ctx);
}

function deleteOneRoute(app: App, ctx: CoreContext): void {
  const schema = {
    tags: TAGS,
    params: LoginSessionParams,
    response: { 200: OkResponse, ...errors },
  };
  app.delete("/api/v1/auth/sessions/:id", { config: READ, schema }, async (request, reply) => {
    const { user, hash } = sessionOf(request);
    const own = ctx.auth.endSession(user, hash, request.params.id);
    // Die eigene Sitzung abmelden heißt abmelden: Cookie löschen
    if (own) reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true as const };
  });
}

function deleteOthersRoute(app: App, ctx: CoreContext): void {
  const schema = {
    ...{ tags: TAGS, querystring: LoginSessionDeleteQuery },
    response: { 200: OkResponse, ...errors },
  };
  app.delete("/api/v1/auth/sessions", { config: READ, schema }, async (request) => {
    const { user, hash } = sessionOf(request);
    ctx.auth.endOtherSessions(user, hash);
    return { ok: true as const };
  });
}

/** Benutzer und sha256 der Sitzung dieser Anfrage; 401 ohne Sitzung (Token, anonym) */
function sessionOf(request: FastifyRequest) {
  const { user, sessionId } = request.auth;
  if (!user || !sessionId) {
    throw new HttpError(401, "unauthorized", "Login with a user session required");
  }
  return { user, hash: sessionId };
}
