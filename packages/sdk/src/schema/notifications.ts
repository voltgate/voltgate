// Benachrichtigungen je Gerät: Regeln im Core, zugestellt von Addons (→ ADR-040)
import Type, { type Static } from "typebox";
import { NodeId } from "./site.js";

/** Meldungen, die sich je Gerät einstellen lassen, in der Reihenfolge der Anzeige */
export const NOTIFICATION_KINDS = ["started", "finished", "unreachable", "planMissed"] as const;

export const NotificationKind = Type.Union([
  Type.Literal("started"),
  Type.Literal("finished"),
  Type.Literal("unreachable"),
  Type.Literal("planMissed"),
]);
export type NotificationKind = Static<typeof NotificationKind>;

/** `once`: die nächste Meldung, danach steht die Regel auf `off` */
export const NotificationMode = Type.Union([
  Type.Literal("off"),
  Type.Literal("once"),
  Type.Literal("always"),
]);
export type NotificationMode = Static<typeof NotificationMode>;

const RunThreshold = Type.Number({
  minimum: 1,
  maximum: 5000,
  description: "Fertig, wenn die Leistung höchstens so hoch ist [W]; bei Wallboxen ohne Wirkung",
});
const RunDelay = Type.Integer({
  minimum: 1,
  maximum: 60,
  description: "Wartezeit bis „fertig“ [min]",
});

/** Wann ein Verbraucher als fertig gilt */
export const RunSettings = Type.Object(
  { threshold: RunThreshold, delay: RunDelay },
  { additionalProperties: false },
);
export type RunSettings = Static<typeof RunSettings>;

export const NotificationRule = Type.Object({ kind: NotificationKind, mode: NotificationMode });
export type NotificationRule = Static<typeof NotificationRule>;

export const NotificationDelivery = Type.Union(
  [Type.Literal("ready"), Type.Literal("no-channel"), Type.Literal("missing")],
  {
    description:
      "`ready`: ein Addon stellt zu; `no-channel`: das Addon läuft, aber kein Kanal nimmt Meldungen der Geräte an; `missing`: kein laufendes Addon stellt zu",
  },
);
export type NotificationDelivery = Static<typeof NotificationDelivery>;

export const AssetNotifications = Type.Object({
  asset: NodeId,
  rules: Type.Array(NotificationRule, {
    description: "Nur die Meldungen, die es für dieses Gerät gibt; ohne Einstellung die Vorgabe",
  }),
  run: Type.Union(
    [
      Type.Object({
        threshold: RunThreshold,
        delay: RunDelay,
        source: Type.Union([Type.Literal("power"), Type.Literal("charger")]),
      }),
      Type.Null(),
    ],
    { description: "Erkennung von „fertig“; null ohne Messung und Wallbox" },
  ),
  running: Type.Boolean({ description: "Das Gerät läuft gerade" }),
  delivery: NotificationDelivery,
});
export type AssetNotifications = Static<typeof AssetNotifications>;

export const NotificationRuleParams = Type.Object({ id: NodeId, kind: NotificationKind });
export const NotificationModeBody = Type.Object(
  { mode: NotificationMode },
  { additionalProperties: false },
);

/** Gespeicherte Regeln; fehlende Meldungen haben die Vorgabe */
export const NotificationRules = Type.Object({
  started: Type.Optional(NotificationMode),
  finished: Type.Optional(NotificationMode),
  unreachable: Type.Optional(NotificationMode),
  planMissed: Type.Optional(NotificationMode),
});
export type NotificationRules = Static<typeof NotificationRules>;

/** Eintrag der Tabelle `asset_notifications`; `null` = Vorgabe */
export const StoredNotifications = Type.Object({
  asset: NodeId,
  rules: NotificationRules,
  threshold: Type.Union([RunThreshold, Type.Null()]),
  delay: Type.Union([RunDelay, Type.Null()]),
});
export type StoredNotifications = Static<typeof StoredNotifications>;
