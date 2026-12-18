// Schemas für Systeminformationen, Health und Logs
import Type, { type Static } from "typebox";
import { Scope } from "./auth.js";
import { CycleHealth } from "../control.js";

export const SessionInfo = Type.Object({
  authenticated: Type.Boolean(),
  scope: Type.Union([Scope, Type.Null()], { description: "Stufe der Anfrage, null ohne Zugriff" }),
});
export type SessionInfo = Static<typeof SessionInfo>;

export const SystemInfo = Type.Object({
  version: Type.String(),
  api: Type.String({ description: "Version der Plattform-API" }),
  setupRequired: Type.Boolean({ description: "Noch kein Admin-Passwort gesetzt" }),
  publicRead: Type.Boolean(),
  timezone: Type.String({ description: "Zeitzone der Anlage (IANA) aus den Systemeinstellungen" }),
  houseName: Type.Union([Type.String(), Type.Null()], {
    description: "Name des Hauses aus den Systemeinstellungen, null ohne Namen",
  }),
  session: SessionInfo,
});
export type SystemInfo = Static<typeof SystemInfo>;

export const SystemHealth = Type.Object({
  status: Type.Literal("ok"),
  version: Type.String(),
  api: Type.String(),
  uptime: Type.Integer({ description: "Sekunden seit dem Start" }),
  cycle: CycleHealth,
  dryRun: Type.Boolean({ description: "Regelung sendet keine Befehle" }),
});
export type SystemHealth = Static<typeof SystemHealth>;

export const SystemLogs = Type.Object({ lines: Type.Array(Type.String()) });
export type SystemLogs = Static<typeof SystemLogs>;

export const I18nParams = Type.Object({ lang: Type.String({ pattern: "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$" }) });
export type I18nParams = Static<typeof I18nParams>;

/** Flaches Wörterbuch einer Sprache */
export const I18nMessages = Type.Record(Type.String(), Type.String());
export type I18nMessages = Static<typeof I18nMessages>;
