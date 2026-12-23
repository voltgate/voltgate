// Schemas für Systeminformationen, Health, Logs und Log-Level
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

const RuntimeLogLevel = Type.Union([Type.Literal("info"), Type.Literal("debug")]);
const LogDuration = Type.Union([Type.Literal("24h"), Type.Literal("7d"), Type.Literal("permanent")]);

/** Log-Level zur Laufzeit (→ ADR-038) */
export const LogLevelStatus = Type.Object({
  level: Type.Union([Type.Literal("info"), Type.Literal("debug")], {
    description: "Wirksamer Level für Core und Addons",
  }),
  until: Type.Union([Type.Number(), Type.Null()], {
    description: "Ende von debug [ms]; null bei info oder „dauerhaft“",
  }),
  duration: Type.Union([LogDuration, Type.Null()], {
    description: "Gewählte Dauer von debug; null bei info und bei `forced`",
  }),
  forced: Type.Boolean({
    description: "debug über `logLevel` in config.json bzw. `--log-level`; die Auswahl wirkt erst ohne",
  }),
  journal: Type.Boolean({ description: "Das Journal lässt sich herunterladen (unter systemd)" }),
});
export type LogLevelStatus = Static<typeof LogLevelStatus>;

/** Flach statt Union: Fastify entfernt unbekannte Felder vor der Prüfung einer Union */
export const LogLevelBody = Type.Object(
  {
    level: RuntimeLogLevel,
    duration: Type.Optional(
      Type.Union(LogDuration.anyOf, {
        description: "Dauer von debug (Pflicht bei debug, bei info ohne Wirkung)",
      }),
    ),
  },
  { additionalProperties: false },
);
export type LogLevelBody = Static<typeof LogLevelBody>;

/** Zeitraum des Journal-Downloads (→ ADR-038) */
export const JournalRange = Type.Union(
  [Type.Literal("today"), Type.Literal("24h"), Type.Literal("7d")],
  { description: "today = ab Mitternacht in der Zeitzone der Anlage, 24h bzw. 7d bis jetzt" },
);
export type JournalRange = Static<typeof JournalRange>;

export const JournalQuery = Type.Object({ range: JournalRange }, { additionalProperties: false });
export type JournalQuery = Static<typeof JournalQuery>;

export const I18nParams = Type.Object({ lang: Type.String({ pattern: "^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$" }) });
export type I18nParams = Static<typeof I18nParams>;

/** Flaches Wörterbuch einer Sprache */
export const I18nMessages = Type.Record(Type.String(), Type.String());
export type I18nMessages = Static<typeof I18nMessages>;
