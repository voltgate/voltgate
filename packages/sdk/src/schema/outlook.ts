// Ausblick eines Verbrauchers bzw. Speichers im Modus Smart (`GET /api/v1/assets/:id/outlook`):
// Begründung jetzt, Einschaltschwelle, Erlaubnis, Speichermodus und je Strategie die geplanten Zeiten
// der nächsten 24 h (`strategy.outlook`), beim Speicher auch der geplante Ladestand, dazu Preise,
// PV-Prognose und erwartete Leistung. Die Vorschau des Gerätedetails (`POST …/outlook/preview`) rechnet dasselbe mit Entwürfen der Ziele.
// Erklärung, keine Zusage: Die Regelung entscheidet jeden Zyklus neu.
import Type, { type Static } from "typebox";
import {
  BatteryMode,
  ConsumerMode,
  DirectiveKind,
  ManualOverride,
  OutlookThreshold,
  Reason,
} from "./control.js";
import { NodeId } from "./site.js";
import { ImageSlot, StrategyImage, StrategyTargetBody, StrategyTargetInput } from "./strategy.js";

/** Geplante Zeit einer Strategie im Format der Vorgaben (`kind` wie `Directive`) */
export const OutlookSlot = Type.Object(
  {
    start: Type.Number({ description: "Beginn [ms]" }),
    end: Type.Number({ description: "Ende [ms], nach `start`" }),
    kind: DirectiveKind,
    value: Type.Optional(
      Type.Union([Type.Number(), BatteryMode], {
        description: "Mindestleistung [W] bei `min-power`, Modus bei `battery-mode`",
      }),
    ),
  },
  { additionalProperties: false },
);
export type OutlookSlot = Static<typeof OutlookSlot>;

/** Zeitpunkt, bis zu dem eine Strategie ihr Ziel erreichen will */
const OutlookDeadline = Type.Optional(
  Type.Union([Type.Number(), Type.Null()], {
    description: "Zeitpunkt, bis zu dem die Strategie ihr Ziel erreichen will [ms]",
  }),
);

/** Punkt des geplanten Ladestands; dazwischen verläuft er gerade */
export const OutlookSocPoint = Type.Object(
  {
    ts: Type.Number({ description: "Zeitpunkt [ms]" }),
    value: Type.Number({ minimum: 0, maximum: 100, description: "Ladestand [%]" }),
  },
  { additionalProperties: false },
);
export type OutlookSocPoint = Static<typeof OutlookSocPoint>;

/**
 * Geplanter Ladestand eines Speichers mit den Kennzahlen des Plans. Energien, Ladeziel und Haltedauer
 * gelten für die nächsten 24 h, bei kürzerem Plan bis zu dessen Ende
 */
export const OutlookStorage = Type.Object(
  {
    soc: Type.Array(OutlookSocPoint, {
      ...{ minItems: 2, maxItems: 200 },
      description: "Ladestand ab jetzt bis zum Ende des Plans, nach Zeit sortiert",
    }),
    reserveSoc: Type.Number({
      ...{ minimum: 0, maximum: 100 },
      description: "Reserve, bis zu der der Plan entlädt [%]",
    }),
    chargePowerW: Type.Number({ minimum: 0, description: "Höchste Ladeleistung des Plans [W]" }),
    gridWh: Type.Number({ minimum: 0, description: "Energie aus dem Netz fürs Laden [Wh]" }),
    demandWh: Type.Number({ minimum: 0, description: "Erwarteter Bedarf des Hauses [Wh]" }),
    pvWh: Type.Number({ minimum: 0, description: "Erwarteter PV-Ertrag [Wh]" }),
    targetSoc: Type.Union([Type.Number({ minimum: 0, maximum: 100 }), Type.Null()], {
      description: "Ladestand nach dem letzten Netzladen [%], ohne Netzladen null",
    }),
    holdMs: Type.Number({ minimum: 0, description: "Dauer des geplanten Haltens [ms]" }),
    nextChargeAt: Type.Union([Type.Number(), Type.Null()], {
      description:
        "Beginn des nächsten Netzladens [ms], auch nach den 24 h; ohne geplantes Netzladen null",
    }),
  },
  { additionalProperties: false },
);
export type OutlookStorage = Static<typeof OutlookStorage>;

/** Geplanter Ladestand im Beitrag einer Strategie, nur für Ziele vom Typ `storage` */
const OutlookStorageField = Type.Optional(
  Type.Union([OutlookStorage, Type.Null()], {
    description: "Geplanter Ladestand eines Speichers; fehlt bzw. null ohne Plan",
  }),
);

/** Beitrag einer Strategie zum Ausblick eines Knotens */
export const StrategyOutlook = Type.Object(
  {
    slots: Type.Array(OutlookSlot, { maxItems: 500 }),
    note: Type.Union([Reason, Type.Null()], {
      description:
        "Kurzinfo zur Einstellung samt erwartetem Ergebnis, z. B. „An ab 90 % Ladestand“",
    }),
    deadline: OutlookDeadline,
    storage: OutlookStorageField,
  },
  { additionalProperties: false },
);
export type StrategyOutlook = Static<typeof StrategyOutlook>;

/**
 * Anfrage `strategy.outlook`: ein aktives Ziel der Strategie mit dem Abbild des letzten Zyklus. Für
 * die Vorschau des Gerätedetails kann `target.config` ein noch nicht gespeicherter Entwurf sein und
 * das Abbild das Gerät so zeigen, wie es mit „Schalten erlauben“ stünde.
 */
export const StrategyOutlookRequest = Type.Object({
  strategy: Type.String(),
  target: StrategyTargetInput,
  image: StrategyImage,
  now: Type.Number(),
});
export type StrategyOutlookRequest = Static<typeof StrategyOutlookRequest>;

/** Zustand einer Strategie im Ausblick */
export const OutlookState = Type.Union(
  [Type.Literal("ok"), Type.Literal("none"), Type.Literal("failed")],
  {
    description:
      "`ok` mit Zeitplan bzw. Hinweis, `none` ohne Beitrag (Strategie ohne `outlook`), `failed` bei Fehler oder Timeout",
  },
);
export type OutlookState = Static<typeof OutlookState>;

/** Strategie mit aktivem Ziel auf dem Knoten, in der Reihenfolge `control.strategyOrder` */
export const OutlookStrategy = Type.Object({
  key: Type.String({ description: "`<addon>/<id>`" }),
  addon: Type.String(),
  id: Type.String(),
  name: Type.String({ description: "i18n-Schlüssel des Namens" }),
  state: OutlookState,
  slots: Type.Array(OutlookSlot, { description: "Auf die nächsten 24 h geschnitten, sortiert" }),
  note: Type.Union([Reason, Type.Null()]),
  deadline: OutlookDeadline,
  storage: OutlookStorageField,
});
export type OutlookStrategy = Static<typeof OutlookStrategy>;

/** Darf voltgate das Gerät schalten? */
export const OutlookSwitching = Type.Union(
  [Type.Literal("allowed"), Type.Literal("not-allowed"), Type.Literal("unsupported")],
  {
    description:
      "`allowed` mit „Schalten erlauben“ bzw. Speicher mit `battery.control@1`, `not-allowed` ohne Erlaubnis, `unsupported` ohne Schaltfunktion",
  },
);
export type OutlookSwitching = Static<typeof OutlookSwitching>;

/** Zeitreihe im Ausblick (Preise in ct/kWh bzw. PV-Leistung in W), auf 24 h geschnitten */
export const OutlookSeries = Type.Object({
  slots: Type.Array(ImageSlot, { maxItems: 200 }),
  currency: Type.Optional(Type.Union([Type.String(), Type.Null()])),
});
export type OutlookSeries = Static<typeof OutlookSeries>;

/** Entwürfe der Ziele je Strategie (`<addon>/<id>`); ohne Eintrag gilt das gespeicherte Ziel */
export const OutlookPreviewBody = Type.Object(
  {
    targets: Type.Record(Type.String({ maxLength: 100 }), StrategyTargetBody, {
      maxProperties: 50,
    }),
  },
  { additionalProperties: false },
);
export type OutlookPreviewBody = Static<typeof OutlookPreviewBody>;

export const AssetOutlook = Type.Object({
  asset: NodeId,
  function: Type.Union([Type.Literal("consumer"), Type.Literal("storage")]),
  from: Type.Number({ description: "Beginn des Ausblicks [ms] (jetzt)" }),
  to: Type.Number({ description: "Ende des Ausblicks [ms] (jetzt + 24 h)" }),
  switching: OutlookSwitching,
  mode: Type.Union([ConsumerMode, Type.Null()], {
    description: "Gesetzter Modus des Verbrauchers, null beim Speicher",
  }),
  manual: Type.Union([ManualOverride, Type.Null()]),
  reason: Type.Union([Reason, Type.Null()], {
    description: "Begründung der Regelung im letzten Zyklus",
  }),
  threshold: Type.Union([OutlookThreshold, Type.Null()], {
    description: "Nur für Verbraucher mit Erlaubnis",
  }),
  battery: Type.Union([Type.Object({ mode: BatteryMode, reason: Reason }), Type.Null()], {
    description: "Modus des Speichers, solange eine Strategie ihn führt, sonst null",
  }),
  strategies: Type.Array(OutlookStrategy, {
    description:
      "Strategien mit aktivem Ziel auf dem Gerät; leer ohne Erlaubnis (Vorschau: auch ohne Erlaubnis, mit Entwürfen)",
  }),
  prices: Type.Optional(
    Type.Union([OutlookSeries, Type.Null()], { description: "Preise je Slot aus dem Tarif" }),
  ),
  pv: Type.Optional(
    Type.Union([OutlookSeries, Type.Null()], { description: "PV-Prognose je Slot [W]" }),
  ),
  power: Type.Optional(
    Type.Union([Type.Number(), Type.Null()], {
      description:
        "Erwartete Leistung beim Laufen [W]; null beim Speicher bzw. ohne bekannte Leistung",
    }),
  ),
});
export type AssetOutlook = Static<typeof AssetOutlook>;
