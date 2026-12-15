// Schemas für Anmeldung, Sitzungen, API-Tokens und Sicherheits-Einstellungen
import Type, { type Static } from "typebox";
import { MIN_PASSWORD_LENGTH } from "../../internal/project.js";

/** Berechtigungsstufen; `admin` umfasst `control`, `control` umfasst `read` */
export const Scope = Type.Union([Type.Literal("read"), Type.Literal("control"), Type.Literal("admin")]);
export type Scope = Static<typeof Scope>;

export { MIN_PASSWORD_LENGTH };

const Password = Type.String({ minLength: MIN_PASSWORD_LENGTH, maxLength: 256 });

export const SetupBody = Type.Object({ password: Password });
export type SetupBody = Static<typeof SetupBody>;

export const LoginBody = Type.Object({ password: Type.String({ minLength: 1, maxLength: 256 }) });
export type LoginBody = Static<typeof LoginBody>;

export const PasswordChangeBody = Type.Object({
  current: Type.String({ minLength: 1, maxLength: 256 }),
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
});
export type TokenInfo = Static<typeof TokenInfo>;

export const TokenList = Type.Object({ tokens: Type.Array(TokenInfo) });
export type TokenList = Static<typeof TokenList>;

/** Neu angelegtes Token; `token` wird nur dieses eine Mal geliefert */
export const TokenCreated = Type.Object({ token: Type.String(), info: TokenInfo });
export type TokenCreated = Static<typeof TokenCreated>;

export const TokenParams = Type.Object({ id: Type.Integer({ minimum: 1 }) });
export type TokenParams = Static<typeof TokenParams>;

export const SecuritySettings = Type.Object({
  publicRead: Type.Boolean({ description: "Lesen ohne Anmeldung erlaubt" }),
});
export type SecuritySettings = Static<typeof SecuritySettings>;
