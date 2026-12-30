// Ereignisse für Addons (Benachrichtigungen, Pläne): vom Core oder von Addons unter ihrem Namensraum
import Type, { type Static } from "typebox";
import { Reason } from "./control.js";

/** Ereignisse des Cores (Quelle `core`) */
export const CORE_EVENTS = [
  "session.started",
  "session.ended",
  "consumer.started",
  "consumer.finished",
  "device.unreachable",
  "control.paused",
  "update.available",
  "addon.failed",
] as const;
export type CoreEventName = (typeof CORE_EVENTS)[number];

/** Name: Core-Ereignis bzw. `<addon-id>.<name>` (z. B. `strategy-plan.plan.missed`) */
export const EVENT_NAME_PATTERN = "^[a-z0-9][a-z0-9-]*(\\.[a-z0-9][a-zA-Z0-9-]*)+$";
export const EventName = Type.String({ pattern: EVENT_NAME_PATTERN, maxLength: 120 });

/** Muster für Abonnements: Name, `<präfix>.*` oder `*` */
export const EventPattern = Type.String({
  pattern: "^(\\*|[a-z0-9][a-z0-9-]*(\\.[a-z0-9][a-zA-Z0-9-]*)*(\\.\\*)?)$",
  maxLength: 120,
});

const Data = Type.Record(Type.String(), Type.Unknown());

/** Ereignis mit übersetzbarem Text (Titel) und Daten für Webhooks */
export const VoltgateEvent = Type.Object({
  event: EventName,
  /** `core` oder die Addon-id */
  source: Type.String({ maxLength: 100 }),
  ts: Type.Number(),
  text: Reason,
  data: Data,
  /** Betroffene Geräte (IDs) */
  assets: Type.Optional(Type.Array(Type.String({ maxLength: 64 }))),
  /**
   * Nach den Regeln der Geräte zustellen (`true`) oder nicht (`false`); fehlt bei allgemeinen
   * Ereignissen, für die es keine Regel je Gerät gibt
   */
  notify: Type.Optional(Type.Boolean()),
});
export type VoltgateEvent = Static<typeof VoltgateEvent>;

export const EventEmit = Type.Object({
  /** Ohne Präfix; der Core setzt `<addon-id>.` davor */
  name: Type.String({
    pattern: "^[a-z0-9][a-zA-Z0-9-]*(\\.[a-z0-9][a-zA-Z0-9-]*)*$",
    maxLength: 80,
  }),
  text: Reason,
  data: Type.Optional(Data),
  /** Betroffene Geräte (IDs); unbekannte lässt der Core weg */
  assets: Type.Optional(Type.Array(Type.String({ maxLength: 64 }), { maxItems: 20 })),
});
export type EventEmit = Static<typeof EventEmit>;
