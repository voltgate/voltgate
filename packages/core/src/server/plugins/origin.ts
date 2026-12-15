// Schreibende Anfragen mit Sitzungs-Cookie brauchen eine passende Origin bzw. Referer (CSRF-Schutz)
import { HttpError } from "@voltgate/sdk/internal";
import type { FastifyRequest } from "fastify";
import { SESSION_COOKIE } from "../../auth/sessions.js";
import type { App } from "../types.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function registerOriginCheck(app: App): void {
  app.addHook("onRequest", async (request) => {
    if (SAFE_METHODS.has(request.method) || !needsOriginCheck(request)) return;
    if (!originMatches(request)) {
      throw new HttpError(403, "origin-mismatch", "Origin does not match host");
    }
  });
}

/** Nur Anfragen mit Cookie und ohne Bearer-Token; WebSocket-Upgrades prüft ws.ts */
export function needsOriginCheck(request: FastifyRequest): boolean {
  const hasCookie = request.cookies[SESSION_COOKIE] !== undefined;
  return hasCookie && bearerToken(request) === undefined;
}

/** Host aus Origin (bzw. Referer) muss dem Host-Header entsprechen */
export function originMatches(request: FastifyRequest): boolean {
  const source = request.headers.origin ?? request.headers.referer;
  if (!source || source === "null") return false;
  try {
    const origin = new URL(source);
    // Standard-Ports fallen im URL-Host weg: beide Seiten gleich normalisieren
    return origin.host === new URL(`${origin.protocol}//${request.headers.host}`).host;
  } catch {
    return false;
  }
}

export function bearerToken(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  const match = header ? /^Bearer\s+(\S+)$/i.exec(header) : null;
  return match?.[1];
}
