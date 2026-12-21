// Anordnung der Übersicht je Benutzer (/api/v1/dashboard): Reihenfolge der Kennzahlen, der Karten
// der zweiten und dritten Zeile, der Geräte oben in „Favoriten & Aktiv“ und Einstellungen je Karte
// der dritten Zeile. Leer = Standard; unbekannte Schlüssel stören nicht, neue Einträge stehen hinter
// den gespeicherten.
import Type, { type Static } from "typebox";

const keys = (description: string) =>
  Type.Array(Type.String({ maxLength: 120 }), { maxItems: 200, description });

const KPIS = keys("Kennzahlen der ersten Zeile: `pv`, `consumption`, `battery`, `grid`");
const MAIN = keys("Karten der zweiten Zeile: `flow` (Energiefluss), `active` (Favoriten & Aktiv)");
const CARDS = keys(
  "Karten der dritten Zeile: `lead` (Heute) und Dashboard-Karten als `<addon-id>/<element>`",
);
const DEVICES = keys("Geräte oben in „Favoriten & Aktiv“ als IDs");

/** Einstellungen einer Dashboard-Karte, z. B. `{days: 2}`; die Schlüssel legt die Karte selbst fest */
export const CardOptions = Type.Record(
  Type.String(),
  Type.Union([Type.String({ maxLength: 200 }), Type.Number(), Type.Boolean()]),
  { maxProperties: 20, propertyNames: { maxLength: 60 } },
);
export type CardOptions = Static<typeof CardOptions>;

const CARD_OPTIONS = Type.Record(Type.String(), CardOptions, {
  maxProperties: 200,
  propertyNames: { maxLength: 120 },
  description: "Einstellungen je Dashboard-Karte (`<addon-id>/<element>`), z. B. `{days: 2}`",
});

export const DashboardLayout = Type.Object(
  { kpis: KPIS, main: MAIN, cards: CARDS, devices: DEVICES, cardOptions: CARD_OPTIONS },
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
    cardOptions: Type.Optional(CARD_OPTIONS),
  },
  { additionalProperties: false },
);
export type DashboardLayoutPatch = Static<typeof DashboardLayoutPatch>;
