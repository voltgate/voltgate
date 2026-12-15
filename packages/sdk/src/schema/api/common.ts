// Gemeinsame Schemas der REST-API
import Type, { type Static } from "typebox";

/** Fehlerantwort aller Routen */
export const ErrorResponse = Type.Object(
  {
    code: Type.String({ description: "Stabiler Fehlercode, z. B. `unauthorized`" }),
    message: Type.String(),
    details: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  },
);
export type ErrorResponse = Static<typeof ErrorResponse>;

/** Antwort ohne Inhalt */
export const OkResponse = Type.Object({ ok: Type.Literal(true) });
export type OkResponse = Static<typeof OkResponse>;
