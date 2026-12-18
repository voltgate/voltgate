// Allgemeine Systemeinstellungen (Hausname, Adresse, Standort, Historie) als Settings-Schema: Core prüft, UI zeigt
// sie mit `voltgate-form`. Schlüssel ohne Punkte (Feldschlüssel), Gruppen `location` und `history`.
import Type, { type Static } from "typebox";
import type { SettingsSchema } from "./settings-schema.js";

const label = (key: string) => `core.system.field.${key}`;

/** Standard und Grenzen des Schreibintervalls der Historie [s] */
export const HISTORY_FLUSH_DEFAULT = 300;
/** Aufbewahrung der 1-Minuten-Werte [Tage] */
export const RETENTION_1M_DEFAULT = 90;

/** Höchstlänge von Hausname und Adresse */
export const HOUSE_NAME_MAX = 80;
export const ADDRESS_MAX = 200;

/**
 * `timezone` ohne Default im Schema: Es gilt die Zeitzone des Systems. `latitude`/`longitude`
 * sind optional (PV-Prognose ab Phase 12). `houseName` ist öffentlich (Systeminfo), `address`
 * nur für Admins und nur zur Anzeige.
 */
export const SYSTEM_SETTINGS_SCHEMA: SettingsSchema = {
  groups: [
    { id: "location", label: "core.system.group.location" },
    { id: "history", label: "core.system.group.history" },
  ],
  fields: [
    {
      ...{ type: "string", key: "houseName", label: label("houseName"), group: "location" },
      maxLength: HOUSE_NAME_MAX,
    },
    {
      ...{ type: "string", key: "address", label: label("address"), group: "location" },
      ...{ maxLength: ADDRESS_MAX, help: label("addressHelp") },
    },
    {
      ...{ type: "string", key: "timezone", label: label("timezone"), group: "location" },
      ...{ maxLength: 64, help: label("timezoneHelp") },
    },
    {
      ...{ type: "number", key: "latitude", label: label("latitude"), group: "location" },
      ...{ min: -90, max: 90, step: 0.00001 },
    },
    {
      ...{ type: "number", key: "longitude", label: label("longitude"), group: "location" },
      ...{ min: -180, max: 180, step: 0.00001 },
    },
    {
      ...{ type: "duration", key: "historyFlushInterval", label: label("historyFlushInterval") },
      ...{ default: HISTORY_FLUSH_DEFAULT, min: 60, max: 3600, group: "history" },
      help: label("historyFlushIntervalHelp"),
    },
    {
      ...{ type: "number", key: "retention1m", label: label("retention1m"), unit: "d" },
      ...{ default: RETENTION_1M_DEFAULT, min: 1, max: 3650, step: 1, group: "history" },
    },
  ],
};

export const SystemSettings = Type.Object({
  houseName: Type.Optional(
    Type.String({ description: "Name des Hauses, ohne Angabe fehlt das Feld" }),
  ),
  address: Type.Optional(Type.String({ description: "Adresse, nur zur Anzeige" })),
  timezone: Type.String({ description: "IANA-Zeitzone, Standard: Zeitzone des Systems" }),
  latitude: Type.Optional(Type.Number()),
  longitude: Type.Optional(Type.Number()),
  historyFlushInterval: Type.Number({ description: "Schreibintervall der Historie [s]" }),
  retention1m: Type.Number({ description: "Aufbewahrung der 1-Minuten-Werte [Tage]" }),
});
export type SystemSettings = Static<typeof SystemSettings>;

const Clearable = Type.Optional(Type.Union([Type.Number(), Type.Null()]));
const ClearableText = Type.Optional(Type.Union([Type.String(), Type.Null()]));

/** Teilmenge; `null` (bei Texten auch `""`) löscht den Wert */
export const SystemSettingsBody = Type.Object(
  {
    houseName: ClearableText,
    address: ClearableText,
    timezone: Type.Optional(Type.String()),
    latitude: Clearable,
    longitude: Clearable,
    historyFlushInterval: Type.Optional(Type.Number()),
    retention1m: Type.Optional(Type.Number()),
  },
  { additionalProperties: false },
);
export type SystemSettingsBody = Static<typeof SystemSettingsBody>;

/** Standort für Addons (`core.location`); ohne Angabe `null` */
export const Location = Type.Object({
  lat: Type.Union([Type.Number(), Type.Null()]),
  lon: Type.Union([Type.Number(), Type.Null()]),
  timezone: Type.String(),
});
export type Location = Static<typeof Location>;
