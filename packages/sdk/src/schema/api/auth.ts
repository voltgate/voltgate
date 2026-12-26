// Schemas für Anmeldung, Benutzer-Rollen, Sitzungen, API-Tokens und Sicherheits-Einstellungen
import Type, { type Static } from "typebox";
import { MIN_PASSWORD_LENGTH } from "../../internal/project.js";

/** Berechtigungsstufen; `admin` umfasst `control`, `control` umfasst `read` */
export const Scope = Type.Union([Type.Literal("read"), Type.Literal("control"), Type.Literal("admin")]);
export type Scope = Static<typeof Scope>;

export { MIN_PASSWORD_LENGTH };

const Password = Type.String({ minLength: MIN_PASSWORD_LENGTH, maxLength: 256 });

/** Rolle eines Benutzers: Admins verwalten alles, User lesen und schalten freigegebene Geräte */
export const UserRole = Type.Union([Type.Literal("admin"), Type.Literal("user")], {
  description: "Rolle: `admin` verwaltet und schaltet alles, `user` schaltet freigegebene Geräte",
});
export type UserRole = Static<typeof UserRole>;

/** Anmeldename beim Anlegen; gespeichert und verglichen in Kleinbuchstaben */
export const Login = Type.String({
  pattern: "^[A-Za-z0-9._-]{1,32}$",
  description: "Anmeldename (Buchstaben, Ziffern, `.`, `_`, `-`); Groß-/Kleinschreibung egal",
});
export type Login = Static<typeof Login>;

/** Anzeigename eines Benutzers */
export const UserName = Type.String({ minLength: 1, maxLength: 80, description: "Anzeigename" });

export const SetupBody = Type.Object({ name: UserName, login: Login, password: Password });
export type SetupBody = Static<typeof SetupBody>;

/** `login` ohne Muster: ein falsch geschriebener Name ergibt 401 wie ein falsches Passwort */
export const LoginBody = Type.Object({
  login: Type.String({ minLength: 1, maxLength: 64, description: "Anmeldename" }),
  password: Type.String({ minLength: 1, maxLength: 256 }),
});
export type LoginBody = Static<typeof LoginBody>;

export const PasswordChangeBody = Type.Object({
  current: Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 256,
      description: "Bisheriges Passwort; nur nach einem Startpasswort nicht nötig",
    }),
  ),
  password: Password,
});
export type PasswordChangeBody = Static<typeof PasswordChangeBody>;

export const TokenCreateBody = Type.Object({
  name: Type.String({ minLength: 1, maxLength: 80 }),
  scope: Scope,
});
export type TokenCreateBody = Static<typeof TokenCreateBody>;

export const TokenInfo = Type.Object({
  id: Type.Integer(),
  name: Type.String(),
  scope: Scope,
  created: Type.Integer({ description: "ms seit Epoche" }),
  lastUsed: Type.Union([Type.Integer(), Type.Null()]),
  createdBy: Type.Union([Type.Object({ id: Type.Integer(), name: Type.String() }), Type.Null()], {
    description: "Benutzer, der das Token angelegt hat; null, wenn es ihn nicht mehr gibt",
  }),
});
export type TokenInfo = Static<typeof TokenInfo>;

export const TokenList = Type.Object({ tokens: Type.Array(TokenInfo) });
export type TokenList = Static<typeof TokenList>;

/** Neu angelegtes Token; `token` wird nur dieses eine Mal geliefert */
export const TokenCreated = Type.Object({ token: Type.String(), info: TokenInfo });
export type TokenCreated = Static<typeof TokenCreated>;

export const TokenParams = Type.Object({ id: Type.Integer({ minimum: 1 }) });
export type TokenParams = Static<typeof TokenParams>;

export const LoginSessionDevice = Type.Union(
  [
    Type.Literal("phone"),
    Type.Literal("tablet"),
    Type.Literal("mac"),
    Type.Literal("windows"),
    Type.Literal("linux"),
    Type.Literal("other"),
  ],
  { description: "Gerät aus dem User-Agent beim Login; `null` für Sitzungen von vor 0.8.0" },
);
export type LoginSessionDevice = Static<typeof LoginSessionDevice>;

export const LoginSessionBrowser = Type.Union(
  [
    Type.Literal("safari"),
    Type.Literal("chrome"),
    Type.Literal("firefox"),
    Type.Literal("edge"),
    Type.Literal("other"),
  ],
  { description: "Browser aus dem User-Agent beim Login; `null` für Sitzungen von vor 0.8.0" },
);
export type LoginSessionBrowser = Static<typeof LoginSessionBrowser>;

/** Eine Anmeldung des Benutzers; den rohen User-Agent speichert voltgate nicht */
export const LoginSessionEntry = Type.Object({
  id: Type.String({ description: "Kurzkennung (Anfang des gespeicherten sha256, nie der Cookie)" }),
  device: Type.Union([LoginSessionDevice, Type.Null()]),
  browser: Type.Union([LoginSessionBrowser, Type.Null()]),
  created: Type.Integer({ description: "Anmeldung (ms seit Epoche)" }),
  lastSeen: Type.Union([Type.Integer(), Type.Null()], {
    description: "Letzte Aktivität (ms seit Epoche, auf 5 min genau)",
  }),
  current: Type.Boolean({ description: "Die Sitzung dieser Anfrage" }),
});
export type LoginSessionEntry = Static<typeof LoginSessionEntry>;

export const LoginSessionList = Type.Object({ sessions: Type.Array(LoginSessionEntry) });
export type LoginSessionList = Static<typeof LoginSessionList>;

export const LoginSessionParams = Type.Object({ id: Type.String({ pattern: "^[0-9a-f]{16}$" }) });
export type LoginSessionParams = Static<typeof LoginSessionParams>;

export const LoginSessionDeleteQuery = Type.Object(
  { others: Type.Literal(true, { description: "Alle Sitzungen außer der eigenen abmelden" }) },
  { additionalProperties: false },
);
export type LoginSessionDeleteQuery = Static<typeof LoginSessionDeleteQuery>;

/** Hostname ohne Schema, Port und Punkt am Ende */
export const HOST_NAME_PATTERN = "^[A-Za-z0-9_-]+(\\.[A-Za-z0-9_-]+)*$";
export const HOST_NAME_MAX = 253;
export const HostName = Type.String({ maxLength: HOST_NAME_MAX, pattern: HOST_NAME_PATTERN });

export const SecuritySettings = Type.Object({
  publicRead: Type.Boolean({ description: "Lesen ohne Anmeldung erlaubt" }),
  allowedHosts: Type.Array(HostName, {
    description: "Eigene Domains, unter denen voltgate antwortet, in Kleinbuchstaben",
  }),
  configHosts: Type.Array(HostName, {
    description: "Weitere Domains aus `allowedHosts` in config.json (nur lesend)",
  }),
});
export type SecuritySettings = Static<typeof SecuritySettings>;

/** Fehlende Felder bleiben unverändert */
export const SecuritySettingsBody = Type.Object({
  publicRead: Type.Optional(Type.Boolean()),
  allowedHosts: Type.Optional(
    Type.Array(HostName, { maxItems: 20, description: "Ersetzt die Liste" }),
  ),
});
export type SecuritySettingsBody = Static<typeof SecuritySettingsBody>;
