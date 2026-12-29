// Schemas für das Plattform-Update (GET /api/v1/platform, POST /api/v1/platform/update)
import Type, { type Static } from "typebox";
import { ErrorResponse } from "./common.js";

export const UpdateStatusSchema = Type.Object({
  id: Type.String(),
  state: Type.Union(
    [
      Type.Literal("downloading"),
      Type.Literal("installing"),
      Type.Literal("verifying"),
      Type.Literal("done"),
      Type.Literal("failed"),
      Type.Literal("rolled-back"),
    ],
    { description: "rolled-back: neue Version startete nicht gesund, alte Version mit alter DB läuft" },
  ),
  version: Type.String({ description: "Angeforderte Version" }),
  /** Grund bei `failed` und `rolled-back`, sonst `null` */
  error: Type.Union([ErrorResponse, Type.Null()]),
  at: Type.String({ format: "date-time" }),
});
export type UpdateStatusSchema = Static<typeof UpdateStatusSchema>;

export const PlatformRelease = Type.Object({
  version: Type.String(),
  api: Type.String(),
  publishedAt: Type.String(),
  notes: Type.String({ description: "Release-Hinweise (Markdown aus RELEASES.md)" }),
});
export type PlatformRelease = Static<typeof PlatformRelease>;

export const PlatformInfo = Type.Object({
  current: Type.String({ description: "Installierte Version" }),
  latest: Type.Union([PlatformRelease, Type.Null()]),
  updateAvailable: Type.Boolean(),
  canInstall: Type.Boolean({ description: "Paket mit Updater und Path-Unit installiert" }),
  /** Grund, warum sich das neueste Release nicht prüfen ließ */
  checkError: Type.Union([ErrorResponse, Type.Null()]),
  update: Type.Union([UpdateStatusSchema, Type.Null()]),
});
export type PlatformInfo = Static<typeof PlatformInfo>;

export const PlatformQuery = Type.Object({
  refresh: Type.Optional(Type.Literal("1", { description: "Cache umgehen" })),
});
export type PlatformQuery = Static<typeof PlatformQuery>;

export const PlatformUpdateBody = Type.Object({ version: Type.String() });
export type PlatformUpdateBody = Static<typeof PlatformUpdateBody>;

export const PlatformUpdateResponse = Type.Object({ id: Type.String() });
export type PlatformUpdateResponse = Static<typeof PlatformUpdateResponse>;
