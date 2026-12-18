// Favoriten je Benutzer: Geräte, die oben in der Übersicht stehen (Reihenfolge nach dem Setzen)
import Type, { type Static } from "typebox";
import { NodeId } from "../site.js";

export const FavoriteList = Type.Object({
  assets: Type.Array(Type.String(), {
    description: "IDs der Favoriten in der Reihenfolge, in der sie gesetzt wurden",
  }),
  owner: Type.Union([Type.Literal("session"), Type.Literal("admin"), Type.Null()], {
    description:
      "Wessen Favoriten: `session` = der angemeldete Benutzer, `admin` = der älteste Admin (ohne Sitzung, z. B. Lesen ohne Anmeldung oder Token), `null` = es gibt noch keinen Benutzer",
  }),
});
export type FavoriteList = Static<typeof FavoriteList>;

export const FavoriteParams = Type.Object({ assetId: NodeId });
export type FavoriteParams = Static<typeof FavoriteParams>;
