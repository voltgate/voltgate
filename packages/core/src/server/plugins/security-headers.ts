// Security-Header für jede Antwort, auch Fehler und statische Dateien (ADR-023)
import type { App } from "../types.js";

export const SECURITY_HEADERS = {
  // Kein MIME-Sniffing: Addon-Dateien und Uploads laufen sonst ggf. als HTML im Origin der Shell
  "x-content-type-options": "nosniff",
  // Kein Einbetten in fremde Seiten (Clickjacking); X-Frame-Options als Rückfall für ältere Browser
  "content-security-policy": "frame-ancestors 'none'",
  "x-frame-options": "DENY",
  // Pfade enthalten Geräte- und Addon-Ids: kein Referer an fremde Seiten
  "referrer-policy": "same-origin",
} as const;

export function registerSecurityHeaders(app: App): void {
  app.addHook("onSend", async (_request, reply, payload) => {
    void reply.headers(SECURITY_HEADERS);
    return payload;
  });
}
