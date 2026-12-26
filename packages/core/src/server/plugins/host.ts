// Nur Anfragen an erlaubte Hostnamen (→ ADR-020): Bei DNS-Rebinding zeigt eine fremde Domain auf die
// LAN-Adresse von voltgate, Host und Origin nennen dann beide diese Domain. IP-Adressen und Namen,
// die niemand öffentlich registrieren kann, sind immer erlaubt, eigene Domains stehen in den
// Einstellungen bzw. in `allowedHosts` (`AllowedHosts`).
import { HttpError } from "@voltgate/sdk/internal";
import type { FastifyReply, FastifyRequest } from "fastify";
import { isIP } from "node:net";
import { hostname as systemHostname } from "node:os";
import type { CoreContext } from "../../context.js";
import { geocodeLanguage } from "../../house/geocode.js";
import type { App } from "../types.js";

/** Endungen für Namen im Heimnetz (mDNS, Router) */
const LAN_SUFFIXES = [".local", ".lan", ".home.arpa", ".internal", ".localdomain", ".fritz.box"];
/** Höchstens so viele abgelehnte Namen stehen im Log */
const MAX_LOGGED = 50;
const MAX_HEADER = 260;

const NAME = /^([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)\.?(?::\d{1,5})?$/i;
const BRACKETED = /^\[([0-9a-f:.]+)\](?::\d{1,5})?$/i;

/** Hostname aus dem Host-Header ohne Port und Punkt am Ende; ungültig oder fehlend → `null` */
export function hostnameOf(header: string | undefined): string | null {
  if (!header || header.length > MAX_HEADER) return null;
  const name = NAME.exec(header)?.[1] ?? BRACKETED.exec(header)?.[1];
  return name?.toLowerCase() ?? null;
}

/** Name im Heimnetz oder IP-Adresse, ohne Einstellung erlaubt; `hostname` aus `hostnameOf` */
export function isLocalHost(hostname: string): boolean {
  if (isIP(hostname) !== 0) return true;
  if (hostname.includes(":")) return false;
  if (!hostname.includes(".")) return true;
  return LAN_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
}

/** Vor der Anmeldung, auch für statische Dateien und das WebSocket-Upgrade */
export function registerHostCheck(app: App, ctx: CoreContext): void {
  const own = hostnameOf(systemHostname());
  const logged = new Set<string>();
  app.addHook("onRequest", async (request, reply) => {
    const host = hostnameOf(request.headers.host);
    if (host !== null && (isLocalHost(host) || host === own || ctx.hosts.has(host))) return;
    logRejected(ctx, logged, host ?? "?");
    return reject(ctx, request, reply, host ?? "?");
  });
}

/** Je Name einmal; die Zahl ist begrenzt, weil der Client den Namen wählt */
function logRejected(ctx: CoreContext, logged: Set<string>, host: string): void {
  if (logged.has(host) || logged.size >= MAX_LOGGED) return;
  logged.add(host);
  ctx.logger.warn("host rejected", { host });
}

/** 421; der Browser bekommt den Hinweis als reinen Text, weil die Shell unter dem Namen nicht lädt */
function reject(ctx: CoreContext, request: FastifyRequest, reply: FastifyReply, host: string) {
  if (request.headers.accept?.includes("text/html") !== true)
    throw new HttpError(421, "host-not-allowed", "Host not allowed", { host });
  const lang = geocodeLanguage(request.headers["accept-language"]);
  const text = ctx.i18n.translate(lang, "core.error.host-not-allowed", { host });
  return reply.status(421).type("text/plain; charset=utf-8").send(text);
}
