// Schemas der Historie: Messreihen, Energie pro Zeitraum, Sitzungen der Verbraucher
import Type, { type Static, type TSchema } from "typebox";
import { NodeId } from "./site.js";

/** Schlüssel einer Messreihe: Knoten plus Größe, z. B. `grid.power` oder `consumer:wallbox.power` */
export const HISTORY_KEY_PATTERN =
  "^(grid|pv|battery|home|consumer:[a-z0-9][a-z0-9-]{0,62})\\.(power|soc)$";
export const HistoryKey = Type.String({ pattern: HISTORY_KEY_PATTERN });

/** Ein oder mehrere Schlüssel, durch Komma getrennt */
const KeyList = Type.String({
  minLength: 1,
  maxLength: 2000,
  description: "Schlüssel, kommagetrennt",
});
const Ms = (description: string) => Type.Number({ description: `${description} [ms]` });
/** Tag `YYYY-MM-DD` in der Zeitzone des Systems */
export const DAY_PATTERN = "^[0-9]{4}-[0-9]{2}-[0-9]{2}$";
export const Day = Type.String({ pattern: DAY_PATTERN });

export const HistoryLiveQuery = Type.Object({
  key: KeyList,
  since: Type.Optional(Ms("Nur Werte ab diesem Zeitpunkt")),
});
export type HistoryLiveQuery = Static<typeof HistoryLiveQuery>;

export const LivePoint = Type.Object({ ts: Type.Number(), value: Type.Number() });
export type LivePoint = Static<typeof LivePoint>;

/** Rohwerte der letzten 24 h aus dem RAM */
export const HistoryLive = Type.Object({
  series: Type.Array(Type.Object({ key: Type.String(), points: Type.Array(LivePoint) })),
});
export type HistoryLive = Static<typeof HistoryLive>;

export const RESOLUTIONS = ["1m", "15m", "1d"] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

export const SeriesQuery = Type.Object({
  key: KeyList,
  from: Ms("Beginn"),
  to: Ms("Ende (exklusiv)"),
  resolution: Type.Union([Type.Literal("1m"), Type.Literal("15m"), Type.Literal("1d")]),
});
export type SeriesQuery = Static<typeof SeriesQuery>;

/** Abfrage eines Addons (`history.query`): nur aggregierte Reihen, höchstens 31 Tage */
export const ADDON_HISTORY_MAX_DAYS = 31;
export const AddonHistoryQuery = Type.Object({
  key: KeyList,
  from: Ms("Beginn"),
  to: Ms("Ende (exklusiv)"),
  resolution: Type.Union([Type.Literal("15m"), Type.Literal("1d")]),
});
export type AddonHistoryQuery = Static<typeof AddonHistoryQuery>;

const Nullable = Type.Union([Type.Number(), Type.Null()]);

/** Punkt einer Messreihe: Mittelwert, Extremwerte (1m) und Energie (15m netto, 1d Bezug − Abgabe) */
export const SeriesPoint = Type.Object({
  ts: Type.Number({ description: "Beginn des Intervalls [ms]" }),
  avg: Nullable,
  min: Nullable,
  max: Nullable,
  energy: Type.Union([Type.Number(), Type.Null()], { description: "[Wh]" }),
});
export type SeriesPoint = Static<typeof SeriesPoint>;

export const HistorySeries = Type.Object({
  resolution: Type.String(),
  series: Type.Array(Type.Object({ key: Type.String(), points: Type.Array(SeriesPoint) })),
});
export type HistorySeries = Static<typeof HistorySeries>;

export const PERIODS = ["day", "week", "month", "year"] as const;
export type Period = (typeof PERIODS)[number];

export const EnergyQuery = Type.Object({
  period: Type.Union([
    Type.Literal("day"),
    Type.Literal("week"),
    Type.Literal("month"),
    Type.Literal("year"),
  ]),
  date: Type.Optional(Day),
});
export type EnergyQuery = Static<typeof EnergyQuery>;

/** Energie eines Abschnitts in Wh; Kosten in der Währung des Tarifs, sonst `null` */
export const EnergyTotals = Type.Object({
  gridImport: Type.Number(),
  gridExport: Type.Number(),
  pv: Type.Number(),
  batteryCharge: Type.Number(),
  batteryDischarge: Type.Number(),
  consumption: Type.Number({ description: "Verbrauch gesamt (Haus und Verbraucher)" }),
  consumers: Type.Record(Type.String(), Type.Number()),
  cost: Nullable,
  earnings: Type.Optional(
    Type.Union([Type.Number(), Type.Null()], {
      description:
        "Erlös der Einspeisung in `currency`, ohne Tarif in Euro; `null` ohne Vergütung und in Stunden",
    }),
  ),
});
export type EnergyTotals = Static<typeof EnergyTotals>;

export const EnergyBucket = Type.Object({
  start: Type.Number({ description: "Beginn [ms]" }),
  label: Type.String({ description: "Stunde `HH`, Tag `YYYY-MM-DD` oder Monat `YYYY-MM`" }),
  ...EnergyTotals.properties,
});
export type EnergyBucket = Static<typeof EnergyBucket>;

export const EnergyReport = Type.Object({
  period: Type.String(),
  date: Day,
  from: Type.Number(),
  to: Type.Number(),
  timezone: Type.String(),
  currency: Type.Union([Type.String(), Type.Null()]),
  buckets: Type.Array(EnergyBucket),
  totals: EnergyTotals,
  autarky: Type.Union([Type.Number(), Type.Null()], { description: "0–1, Anteil ohne Netzbezug" }),
  selfConsumption: Type.Union([Type.Number(), Type.Null()], {
    description: "0–1, selbst genutzter Anteil der PV-Erzeugung",
  }),
});
export type EnergyReport = Static<typeof EnergyReport>;

export const SessionQuery = Type.Object({
  consumer: Type.Optional(NodeId),
  from: Type.Optional(Ms("Beginn ab")),
  to: Type.Optional(Ms("Beginn vor")),
});
export type SessionQuery = Static<typeof SessionQuery>;

/** Sitzung eines Verbrauchers: Einschalten bis Ausschalten bzw. Anstecken bis Abstecken */
export const ConsumerSession = Type.Object({
  id: Type.String(),
  consumer: NodeId,
  name: Type.String(),
  kind: Type.String(),
  start: Type.Number(),
  end: Type.Union([Type.Number(), Type.Null()], { description: "`null` bei laufender Sitzung" }),
  duration: Type.Number({ description: "[s]" }),
  energy: Type.Number({ description: "[Wh]" }),
  solarShare: Type.Union([Type.Number(), Type.Null()], {
    description: "0–1, Anteil, der nicht aus dem Netz kam",
  }),
  cost: Nullable,
  avgPrice: Type.Union([Type.Number(), Type.Null()], { description: "Kosten pro kWh [ct/kWh]" }),
});
export type ConsumerSession = Static<typeof ConsumerSession>;

export const SessionList = Type.Object({
  currency: Type.Union([Type.String(), Type.Null()]),
  sessions: Type.Array(ConsumerSession),
});
export type SessionList = Static<typeof SessionList>;

/** Schlüssel, in die ein Import schreiben darf (nur Leistung, Energie daraus) */
export const IMPORT_KEY_PATTERN =
  "^(grid|pv|battery|home|consumer:[a-z0-9][a-z0-9-]{0,62})\\.power$";
const ImportKey = Type.String({ pattern: IMPORT_KEY_PATTERN });
const Wh = (description: string) => Type.Number({ minimum: 0, description: `${description} [Wh]` });

/** Höchstzahl an Zeilen pro Art in einem Aufruf von `history.import` (ein Block, eine Transaktion) */
export const HISTORY_IMPORT_MAX_ROWS = 5000;
/** Länge eines 15-Minuten-Intervalls [ms] */
export const QUARTER_MS = 900_000;

/** 15-Minuten-Energie: `ts` auf eine Viertelstunde ausgerichtet, Energie netto (Vorzeichen wie Leistung) */
export const ImportQuarter = Type.Object(
  {
    key: ImportKey,
    ts: Type.Integer({ minimum: 0, multipleOf: QUARTER_MS, description: "Beginn [ms]" }),
    energy: Type.Number({ description: "Netto-Energie [Wh], z. B. Netz: Bezug − Einspeisung" }),
  },
  { additionalProperties: false },
);
export type ImportQuarter = Static<typeof ImportQuarter>;

/** Tagesenergie in der Zeitzone des Systems */
export const ImportDay = Type.Object(
  {
    key: ImportKey,
    day: Day,
    importWh: Wh("Positive Richtung (Bezug, Erzeugung, Entladen, Verbrauch)"),
    exportWh: Wh("Negative Richtung (Einspeisung, Laden)"),
    cost: Type.Optional(Type.Union([Type.Number({ minimum: 0 }), Type.Null()])),
  },
  { additionalProperties: false },
);
export type ImportDay = Static<typeof ImportDay>;

/** Abgeschlossene Sitzung eines Verbrauchers; `id` ist eindeutig im Addon (der Core setzt `<addon-id>:` davor) */
export const ImportSession = Type.Object(
  {
    id: Type.String({ pattern: "^[A-Za-z0-9_.-]{1,80}$" }),
    consumer: NodeId,
    start: Type.Number({ minimum: 0 }),
    end: Type.Number({ minimum: 0 }),
    energy: Wh("Energie"),
    solar: Wh("Anteil, der nicht aus dem Netz kam"),
    cost: Type.Union([Type.Number({ minimum: 0 }), Type.Null()]),
  },
  { additionalProperties: false },
);
export type ImportSession = Static<typeof ImportSession>;

const Rows = <T extends TSchema>(item: T) =>
  Type.Optional(Type.Array(item, { maxItems: HISTORY_IMPORT_MAX_ROWS }));

/**
 * Ein Block für `history.import`; vorhandene Intervalle, Tage und Sitzungen bleiben unverändert. Ausnahme:
 * Ergeben die Viertelstunden eines Tags nach dem Import mehr als sein gespeicherter Wert, gilt der größere.
 * Der Core lässt eine Sitzung aus, wenn Sitzungen desselben Verbrauchers, die nicht von diesem Addon
 * stammen, mindestens die Hälfte ihrer Dauer abdecken.
 */
export const HistoryImport = Type.Object(
  { quarters: Rows(ImportQuarter), days: Rows(ImportDay), sessions: Rows(ImportSession) },
  { additionalProperties: false },
);
export type HistoryImport = Static<typeof HistoryImport>;

const Counts = Type.Object({
  quarters: Type.Integer({ minimum: 0 }),
  days: Type.Integer({ minimum: 0 }),
  sessions: Type.Integer({ minimum: 0 }),
});

/** Geschrieben bzw. übersprungen, weil schon vorhanden (bei Sitzungen auch: schon aufgezeichnet) */
export const HistoryImportResult = Type.Object({ written: Counts, skipped: Counts });
export type HistoryImportResult = Static<typeof HistoryImportResult>;
