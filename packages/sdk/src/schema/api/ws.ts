// Nachrichten des WebSockets /api/v1/ws (Quelle für AsyncAPI 3)
import Type, { type Static } from "typebox";
import { AddonStatusList } from "./addons.js";
import { DatapointList } from "./devices.js";
import { Site, SiteLive } from "../site.js";
import { ConsumerList, ControlSummary } from "../control.js";
import { SystemHealth } from "./system.js";
import { DiscoveryList } from "../discovery.js";

/** Themen, die ein Client abonnieren kann */
export const WsTopic = Type.Union([
  Type.Literal("system"),
  Type.Literal("addons"),
  Type.Literal("datapoints"),
  Type.Literal("site"),
  Type.Literal("site.live"),
  Type.Literal("control"),
  Type.Literal("consumers"),
  Type.Literal("discovery"),
  Type.Literal("favorites"),
  Type.Literal("notifications"),
]);
export type WsTopic = Static<typeof WsTopic>;

/** Filter eines Abos; nur `datapoints` wertet ihn aus */
export const WsFilter = Type.Object(
  {
    device: Type.Optional(Type.String({ maxLength: 63 })),
    capability: Type.Optional(Type.String({ maxLength: 80 })),
  },
  { additionalProperties: false },
);
export type WsFilter = Static<typeof WsFilter>;

export const WsSubscribe = Type.Object({
  type: Type.Literal("subscribe"),
  topic: WsTopic,
  filter: Type.Optional(WsFilter),
});

export const WsUnsubscribe = Type.Object({ type: Type.Literal("unsubscribe"), topic: WsTopic });

/** Nachrichten vom Client an den Core */
export const WsClientMessage = Type.Union([WsSubscribe, WsUnsubscribe]);
export type WsClientMessage = Static<typeof WsClientMessage>;

export const WsHello = Type.Object({
  type: Type.Literal("hello"),
  api: Type.String(),
  version: Type.String(),
});

export const WsSystemEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("system"),
  payload: SystemHealth,
});

/** Statuswechsel der Addons; der Snapshot enthält alle Addons */
export const WsAddonsEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("addons"),
  payload: AddonStatusList,
});

/** Datenpunkte: zuerst alle passenden, danach nur geänderte Werte und Qualitäten */
export const WsDatapointsEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("datapoints"),
  payload: DatapointList,
});

/** Anlagenbaum nach jedem Speichern */
export const WsSiteEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("site"),
  payload: Site,
});

/** Werte der Anlage, höchstens einmal pro Sekunde und nur bei Änderung */
export const WsSiteLiveEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("site.live"),
  payload: SiteLive,
});

/** Zusammenfassung jedes Regelzyklus; Snapshot ist der letzte Zyklus (oder `null`) */
export const WsControlEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("control"),
  payload: Type.Union([ControlSummary, Type.Null()]),
});

/** Zustand aller Verbraucher, nur bei Änderung */
export const WsConsumersEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("consumers"),
  payload: ConsumerList,
});

/** Inbox der Discovery nach jeder Suche und nach „Ignorieren“; nur für Admins */
export const WsDiscoveryEvent = Type.Object(
  {
    type: Type.Literal("event"),
    topic: Type.Literal("discovery"),
    payload: DiscoveryList,
  },
  {
    description:
      "Nur für Admins: ein Abo mit niedrigerer Stufe beantwortet der Core mit `error` und `code: \"forbidden\"`",
  },
);

/** Favoriten eines Benutzers haben sich geändert (ohne Inhalt; die Liste liefert `GET /api/v1/favorites`) */
export const WsFavoritesEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("favorites"),
  payload: Type.Object({
    user: Type.Union([Type.Integer(), Type.Null()], {
      description: "ID des Benutzers, dessen Favoriten sich geändert haben; im Snapshot `null`",
    }),
  }),
});

/** Benachrichtigungen je Gerät: Regel, Lauf oder Zustellung geändert (ohne Inhalt) */
export const WsNotificationsEvent = Type.Object({
  type: Type.Literal("event"),
  topic: Type.Literal("notifications"),
  payload: Type.Object({
    asset: Type.Union([Type.String(), Type.Null()], {
      description:
        "ID des Geräts, dessen `GET /api/v1/assets/{id}/notifications` sich geändert hat; `null` = alle, auch im Snapshot",
    }),
  }),
});

export const WsError = Type.Object({
  type: Type.Literal("error"),
  code: Type.String(),
  message: Type.String(),
});

/** Nachrichten vom Core an den Client; `event` kommt beim Abonnieren zuerst als Snapshot */
export const WsServerMessage = Type.Union([
  WsHello,
  WsSystemEvent,
  WsAddonsEvent,
  WsDatapointsEvent,
  WsSiteEvent,
  WsSiteLiveEvent,
  WsControlEvent,
  WsConsumersEvent,
  WsDiscoveryEvent,
  WsFavoritesEvent,
  WsNotificationsEvent,
  WsError,
]);
export type WsServerMessage = Static<typeof WsServerMessage>;

/** Alle Nachrichten für die AsyncAPI-Beschreibung, nach Richtung */
export const WS_MESSAGES = {
  send: { subscribe: WsSubscribe, unsubscribe: WsUnsubscribe },
  receive: {
    hello: WsHello,
    systemEvent: WsSystemEvent,
    addonsEvent: WsAddonsEvent,
    datapointsEvent: WsDatapointsEvent,
    siteEvent: WsSiteEvent,
    siteLiveEvent: WsSiteLiveEvent,
    controlEvent: WsControlEvent,
    consumersEvent: WsConsumersEvent,
    discoveryEvent: WsDiscoveryEvent,
    favoritesEvent: WsFavoritesEvent,
    notificationsEvent: WsNotificationsEvent,
    error: WsError,
  },
} as const;
