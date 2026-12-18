// Schemas für Systeminformationen, Health und Logs
import Type, { type Static } from "typebox";
import { Scope, UserRole } from "./auth.js";
import { CycleHealth } from "../control.js";

/** Angemeldeter Benutzer einer Sitzung */
export const SessionUser = Type.Object({
  id: Type.Integer(),
  name: Type.String({ description: "Anzeigename" }),
  login: Type.String({ description: "Anmeldename in Kleinbuchstaben" }),
  role: UserRole,
  passwordChange: Type.Boolean({
    description: "Startpasswort: die Sitzung ist nur lesend, bis ein eigenes Passwort gesetzt ist",
  }),
});
export type SessionUser = Static<typeof SessionUser>;

export const SessionInfo = Type.Object({
  authenticated: Type.Boolean(),
  scope: Type.Union([Scope, Type.Null()], { description: "Stufe der Anfrage, null ohne Zugriff" }),
  user: Type.Union([SessionUser, Type.Null()], {
    description: "Benutzer der Sitzung; null bei API-Tokens und ohne Anmeldung",
  }),
  switchable: Type.Union([Type.Literal("all"), Type.Array(Type.String())], {
    description:
      "Geräte, die die Anfrage schalten darf: `all` (Admin, Token `control`/`admin`) oder die IDs der freigegebenen Geräte; nur Geräte mit „Schalten erlauben“ bzw. Speicher (`canSwitch`)",
  }),
});
export type SessionInfo = Static<typeof SessionInfo>;

export const SystemInfo = Type.Object({
  version: Type.String(),
  api: Type.String({ description: "Version der Plattform-API" }),
  setupRequired: Type.Boolean({ description: "Noch kein Benutzer angelegt" }),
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
