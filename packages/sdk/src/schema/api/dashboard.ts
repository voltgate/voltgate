// Anordnung der Übersicht je Benutzer (/api/v1/dashboard): Reihenfolge der Kennzahlen, der Karten
// der zweiten und dritten Zeile und der Geräte oben in „Favoriten & Aktiv“. Leer = Standard;
// unbekannte Schlüssel stören nicht, neue Einträge stehen hinter den gespeicherten.
import Type, { type Static } from "typebox";

const keys = (description: string) =>
  Type.Array(Type.String({ maxLength: 120 }), { maxItems: 200, description });

const KPIS = keys("Kennzahlen der ersten Zeile: `pv`, `consumption`, `battery`, `grid`");
const MAIN = keys("Karten der zweiten Zeile: `flow` (Energiefluss), `active` (Favoriten & Aktiv)");
const CARDS = keys(
  "Karten der dritten Zeile: `lead` (Heute) und Dashboard-Karten als `<addon-id>/<element>`",
);
const DEVICES = keys("Geräte oben in „Favoriten & Aktiv“ als IDs");

export const DashboardLayout = Type.Object(
  { kpis: KPIS, main: MAIN, cards: CARDS, devices: DEVICES },
  { additionalProperties: false },
);
export type DashboardLayout = Static<typeof DashboardLayout>;

/** Nur die angegebenen Felder ändern sich (Shell und Übersicht speichern getrennt) */
export const DashboardLayoutPatch = Type.Object(
  {
    kpis: Type.Optional(KPIS),
    main: Type.Optional(MAIN),
    cards: Type.Optional(CARDS),
    devices: Type.Optional(DEVICES),
  },
  { additionalProperties: false },
);
export type DashboardLayoutPatch = Static<typeof DashboardLayoutPatch>;
