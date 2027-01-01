// Regelung: Modi, Begründungen, Entscheidungen, Entscheidungs-Log und Zustand der Verbraucher
import Type, { type Static } from "typebox";
import { NodeId } from "./site.js";
import { Quality } from "./capabilities.js";
import { SettingValues } from "./settings-schema.js";

export const ConsumerMode = Type.Union([
  Type.Literal("off"),
  Type.Literal("smart"),
  Type.Literal("on"),
]);
export type ConsumerMode = Static<typeof ConsumerMode>;

/** Art aus der Capability des Knotens; `meter` wird nur gemessen, nicht geregelt */
export const ConsumerKind = Type.Union([
  Type.Literal("switch"),
  Type.Literal("charger"),
  Type.Literal("meter"),
]);
export type ConsumerKind = Static<typeof ConsumerKind>;

/** Begründung als i18n-Schlüssel mit Parametern, z. B. `core.reason.surplus` */
export const Reason = Type.Object({
  key: Type.String({ maxLength: 120 }),
  params: Type.Optional(Type.Record(Type.String(), Type.Union([Type.Number(), Type.String()]))),
});
export type Reason = Static<typeof Reason>;

/** Ziel eines Verbrauchers im Zyklus; `value` ist der Ladestrom [A], `phases` die Phasen einer Wallbox */
export const Decision = Type.Object({
  consumer: NodeId,
  action: Type.Union([Type.Literal("on"), Type.Literal("off")]),
  value: Type.Optional(Type.Number()),
  phases: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(3)])),
  changed: Type.Boolean({ description: "Weicht vom bisherigen Zustand ab (Befehl nötig)" }),
  reason: Reason,
});
export type Decision = Static<typeof Decision>;

const Watts = Type.Union([Type.Number(), Type.Null()]);

export const BatteryMode = Type.Union([
  Type.Literal("normal"),
  Type.Literal("hold"),
  Type.Literal("charge"),
]);
export type BatteryMode = Static<typeof BatteryMode>;

export const DirectiveKind = Type.Union([
  Type.Literal("force-on"),
  Type.Literal("force-off"),
  Type.Literal("min-power"),
  Type.Literal("battery-mode"),
]);
export type DirectiveKind = Static<typeof DirectiveKind>;

/**
 * Vorgabe einer Strategie für einen Knoten: `force-on`/`force-off` für Verbraucher, `min-power` (W)
 * für Wallboxen, `battery-mode` für Speicher mit `battery.control@1`. `until` [ms]:
 * voraussichtliches Ende für die Anzeige; gilt nur im gelieferten Zyklus
 */
export const Directive = Type.Object(
  {
    target: NodeId,
    kind: DirectiveKind,
    value: Type.Optional(Type.Union([Type.Number(), BatteryMode])),
    until: Type.Number(),
    reason: Reason,
  },
  { additionalProperties: false },
);
export type Directive = Static<typeof Directive>;

/** Gültige, wirksame Vorgabe mit Herkunft (Addon, Strategie und deren Name) */
export const AppliedDirective = Type.Object({
  ...Directive.properties,
  addon: Type.String(),
  strategy: Type.String(),
  name: Type.String({ description: "i18n key of the strategy name" }),
});
export type AppliedDirective = Static<typeof AppliedDirective>;

/** Modus eines Speichers im Zyklus (nur Speicher, die Ziel einer Strategie sind) */
export const BatteryDecision = Type.Object({
  storage: NodeId,
  mode: BatteryMode,
  changed: Type.Boolean(),
  reason: Reason,
});
export type BatteryDecision = Static<typeof BatteryDecision>;

export const CycleInputs = Type.Object({
  grid: Watts,
  pv: Watts,
  battery: Type.Union([
    Type.Object({ power: Type.Number(), soc: Type.Number(), priorityUntilSoc: Type.Number() }),
    Type.Null(),
  ]),
  reserve: Type.Number(),
  available: Watts,
});
export type CycleInputs = Static<typeof CycleInputs>;

/** Eintrag im Entscheidungs-Log; gleiche Folgezyklen fasst `repeats` bis `until` zusammen */
export const DecisionEntry = Type.Object({
  cycle: Type.Integer(),
  ts: Type.Number(),
  until: Type.Number(),
  repeats: Type.Integer({ minimum: 0 }),
  dryRun: Type.Boolean(),
  inputs: CycleInputs,
  directives: Type.Array(AppliedDirective),
  decisions: Type.Array(Decision),
  batteries: Type.Array(BatteryDecision),
});
export type DecisionEntry = Static<typeof DecisionEntry>;

export const DecisionList = Type.Object({ entries: Type.Array(DecisionEntry) });
export type DecisionList = Static<typeof DecisionList>;

export const DecisionQuery = Type.Object({
  since: Type.Optional(Type.Number({ description: "Nur Einträge ab diesem Zeitpunkt [ms]" })),
  consumer: Type.Optional(NodeId),
});
export type DecisionQuery = Static<typeof DecisionQuery>;

/** Globale Settings (siehe `CONTROL_SETTINGS_SCHEMA`) */
export const ControlSettings = Type.Object({
  cycleInterval: Type.Number({ description: "Takt [s], Standard 10" }),
  dryRun: Type.Boolean({ description: "Nur entscheiden und protokollieren, Standard true" }),
  reserve: Type.Number({ description: "Abstand zum Netzbezug [W], Standard 100" }),
  holdAfterStale: Type.Number({
    description: "Letzte Entscheidung halten [s] nach dem letzten guten Netzwert, Standard 60",
  }),
});
export type ControlSettings = Static<typeof ControlSettings>;

export const ControlSettingsBody = Type.Partial(ControlSettings, { additionalProperties: false });
export type ControlSettingsBody = Static<typeof ControlSettingsBody>;

/** Handschaltung am Gerät: Modus bis `until` (ms) bzw. ohne Ende (`null`, `keep`) */
export const ManualOverride = Type.Object({
  mode: Type.Union([Type.Literal("on"), Type.Literal("off")]),
  since: Type.Number(),
  until: Type.Union([Type.Number(), Type.Null()]),
  current: Type.Optional(
    Type.Number({
      description: "Am Gerät eingestellter Ladestrom [A] einer Wallbox, Obergrenze bei `on`",
    }),
  ),
});
export type ManualOverride = Static<typeof ManualOverride>;

/** Einschaltschwelle bei PV-Überschuss wie in der Regelung (`need × sunShare`) */
export const OutlookThreshold = Type.Object({
  watts: Type.Union([Type.Number(), Type.Null()], {
    description: "Überschuss [W], ab dem der Verbraucher einschaltet; null ohne bekannte Leistung",
  }),
  need: Type.Union([Type.Number(), Type.Null()], { description: "Bedarf [W]" }),
  sunShare: Type.Number({ description: "Sonnenanteil 1…100 %" }),
  basis: Type.Union(
    [Type.Literal("charger"), Type.Literal("nominal"), Type.Literal("learned"), Type.Null()],
    {
      description:
        "Herkunft des Bedarfs: Mindestleistung der Wallbox, Nennleistung bzw. gelernte Leistung",
    },
  ),
});
export type OutlookThreshold = Static<typeof OutlookThreshold>;

/** Zustand eines Verbrauchers für Liste, Karte und Detail */
export const ConsumerStatus = Type.Object({
  id: NodeId,
  name: Type.String(),
  kind: ConsumerKind,
  device: Type.Union([Type.String(), Type.Null()]),
  priority: Type.Integer({ minimum: 1 }),
  mode: ConsumerMode,
  on: Type.Union([Type.Boolean(), Type.Null()]),
  power: Watts,
  quality: Type.Union([Quality, Type.Null()]),
  current: Type.Union([Type.Number(), Type.Null()], { description: "Ladestrom [A] der Wallbox" }),
  learnedPower: Watts,
  sessionEnergy: Type.Number({ description: "Energie seit dem Einschalten [Wh]" }),
  reason: Type.Union([Reason, Type.Null()]),
  reachable: Type.Boolean({ description: "Zustand des Geräts ist aktuell (Qualität `good`)" }),
  manual: Type.Union([ManualOverride, Type.Null()]),
  circuits: Type.Array(Type.String(), {
    description: "Namen der Stromkreise und des Netzanschlusses mit Grenzen auf dem Pfad",
  }),
  directive: Type.Union([AppliedDirective, Type.Null()], {
    description: "Wirksame Vorgabe einer Strategie im letzten Zyklus",
  }),
  threshold: Type.Union([OutlookThreshold, Type.Null()], {
    description: "Einschaltschwelle im Modus Smart, null für nur gemessene Verbraucher",
  }),
});
export type ConsumerStatus = Static<typeof ConsumerStatus>;

export const ConsumerList = Type.Object({
  dryRun: Type.Boolean(),
  consumers: Type.Array(ConsumerStatus),
});
export type ConsumerList = Static<typeof ConsumerList>;

export const ConsumerDetail = Type.Object({
  consumer: ConsumerStatus,
  settings: SettingValues,
});
export type ConsumerDetail = Static<typeof ConsumerDetail>;

export const ConsumerParams = Type.Object({ id: NodeId });
export const ConsumerModeBody = Type.Object(
  { mode: ConsumerMode },
  { additionalProperties: false },
);
export type ConsumerModeBody = Static<typeof ConsumerModeBody>;
export const ConsumerSettingsBody = Type.Object(
  { settings: SettingValues },
  { additionalProperties: false },
);
export type ConsumerSettingsBody = Static<typeof ConsumerSettingsBody>;
export const ConsumerOrderBody = Type.Object(
  { order: Type.Array(NodeId, { maxItems: 200, uniqueItems: true }) },
  { additionalProperties: false },
);
export type ConsumerOrderBody = Static<typeof ConsumerOrderBody>;

/** Zusammenfassung eines Zyklus (WS `control`) */
/** Auslastung eines Knotens mit Grenze (Netzanschluss oder Stromkreis) im letzten Zyklus */
export const LimitLoad = Type.Object({
  node: NodeId,
  maxCurrent: Type.Union([Type.Number(), Type.Null()], {
    description: "Grenze je Phase [A], null ohne",
  }),
  maxPower: Type.Union([Type.Number(), Type.Null()], { description: "Grenze [W], null ohne" }),
  w: Type.Number({ description: "Last [W]: gemessen, ohne Zähler die Summe der Kinder" }),
  a: Type.Number({ description: "Strom der höchsten Phase [A], ohne Phasenwerte geschätzt" }),
  currents: Type.Union([Type.Array(Type.Number()), Type.Null()], {
    description:
      "Ströme L1–L3 [A] aus `meter.power@1` des Knotens, ohne eigenen Zähler aus den Geräten abgeleitet (`estimated`), sonst null",
  }),
  estimated: Type.Boolean({
    description:
      "`currents` aus den Geräten abgeleitet: Phasenwerte summiert, Strom ohne bekannte Phase auf der höchsten Phase",
  }),
  limiting: Type.Boolean({
    description: "Die Grenze hat in diesem Zyklus gekürzt oder ein Einschalten verhindert",
  }),
});
export type LimitLoad = Static<typeof LimitLoad>;

export const ControlSummary = Type.Object({
  cycle: Type.Integer(),
  ts: Type.Number(),
  dryRun: Type.Boolean(),
  inputs: CycleInputs,
  decisions: Type.Array(Decision),
  directives: Type.Array(AppliedDirective),
  batteries: Type.Array(BatteryDecision),
  pause: Type.Union([Reason, Type.Null()], {
    description: "Grund, warum die Regelung nicht verteilt (z. B. Netzwert fehlt), sonst null",
  }),
  limits: Type.Array(LimitLoad, {
    description: "Auslastung je Grenze; leer ohne Netzwert, in der Pause und in der Startphase",
  }),
});
export type ControlSummary = Static<typeof ControlSummary>;

/** Schattenbetrieb für die Hinweis-Karte der Übersicht (`GET /api/v1/control/shadow`) */
export const ShadowStatus = Type.Object({
  dryRun: Type.Boolean(),
  since: Type.Union([Type.Number(), Type.Null()], {
    description: "Beginn des laufenden Probelaufs [ms], ohne Probelauf null",
  }),
  endedAt: Type.Union([Type.Number(), Type.Null()], {
    description: "Ende des letzten Probelaufs [ms], solange keiner läuft",
  }),
  days: Type.Integer({ minimum: 0, description: "Volle Tage seit `since`" }),
  decisions: Type.Integer({
    minimum: 0,
    description: "Einträge im Entscheidungs-Log der letzten 24 h (Zyklen mit Änderung)",
  }),
  guide: Type.String({ description: "Anleitung und Checkliste für den Umstieg von evcc" }),
});
export type ShadowStatus = Static<typeof ShadowStatus>;

/** Zustand des Regelzyklus für Health */
export const CycleHealth = Type.Object({
  lastAt: Type.Union([Type.Number(), Type.Null()]),
  durationMs: Type.Union([Type.Number(), Type.Null()]),
  skipped: Type.Integer({ minimum: 0 }),
  count: Type.Integer({ minimum: 0 }),
});
export type CycleHealth = Static<typeof CycleHealth>;
