// Schemas der Benutzerverwaltung (nur Admin): Benutzer, Rollen, Startpasswort
import Type, { type Static } from "typebox";
import { Login, UserName, UserRole } from "./auth.js";

export const UserInfo = Type.Object({
  id: Type.Integer(),
  name: Type.String({ description: "Anzeigename" }),
  login: Type.String({ description: "Anmeldename in Kleinbuchstaben" }),
  role: UserRole,
  passwordChange: Type.Boolean({
    description: "Gilt noch ein Startpasswort (Sitzungen nur lesend bis zum Wechsel)",
  }),
  lastLogin: Type.Union([Type.Integer(), Type.Null()], {
    description: "Letzte Anmeldung (ms seit Epoche), null = noch nie",
  }),
  grants: Type.Array(Type.String(), {
    description: "IDs der Geräte, die der Benutzer schalten darf (nur bei Rolle `user` wirksam)",
  }),
});
export type UserInfo = Static<typeof UserInfo>;

export const UserList = Type.Object({ users: Type.Array(UserInfo) });
export type UserList = Static<typeof UserList>;

export const UserCreateBody = Type.Object(
  { name: UserName, login: Login, role: UserRole },
  { additionalProperties: false },
);
export type UserCreateBody = Static<typeof UserCreateBody>;

export const UserUpdateBody = Type.Object(
  { name: Type.Optional(UserName), login: Type.Optional(Login), role: Type.Optional(UserRole) },
  { additionalProperties: false },
);
export type UserUpdateBody = Static<typeof UserUpdateBody>;

/** Startpasswort: wird nur in dieser einen Antwort geliefert */
export const PasswordReset = Type.Object({
  password: Type.String({ description: "Startpasswort, wird nur dieses eine Mal geliefert" }),
});
export type PasswordReset = Static<typeof PasswordReset>;

/** Neu angelegter Benutzer samt Startpasswort (nur dieses eine Mal) */
export const UserCreated = Type.Object({
  user: UserInfo,
  password: Type.String({ description: "Startpasswort, wird nur dieses eine Mal geliefert" }),
});
export type UserCreated = Static<typeof UserCreated>;

/** Freigaben eines Users: ersetzt die gespeicherte Liste */
export const UserGrantsBody = Type.Object(
  {
    assets: Type.Array(Type.String({ minLength: 1, maxLength: 64 }), {
      maxItems: 500,
      description: "IDs der freigegebenen Geräte (Verbraucher mit Schalter bzw. Wallbox, Speicher)",
    }),
  },
  { additionalProperties: false },
);
export type UserGrantsBody = Static<typeof UserGrantsBody>;

export const UserParams = Type.Object({ id: Type.Integer({ minimum: 1 }) });
export type UserParams = Static<typeof UserParams>;
