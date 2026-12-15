// REST-API /api/v1/views (aktive Views für die Shell) und /api/v1/settings/dashboard
import Type, { type Static } from "typebox";
import { CapabilityId } from "../capabilities.js";
import { AddonId, ViewIcon, ViewSlot } from "../manifest.js";
import { I18nKey, SettingValue } from "../settings-schema.js";

/** View eines aktiven Addons; `module` ist die URL unter `/addons/<id>/<version>/` */
export const ViewInfo = Type.Object({
  addon: AddonId,
  slot: ViewSlot,
  element: Type.String(),
  module: Type.String(),
  label: Type.Optional(I18nKey),
  icon: Type.Optional(ViewIcon),
  path: Type.Optional(Type.String()),
  requires: Type.Array(CapabilityId),
  order: Type.Integer(),
});
export type ViewInfo = Static<typeof ViewInfo>;

/**
 * Views nach `order`; `settings` enthält die Settings der Addons ohne Secrets (`ctx.addon.settings`),
 * `capabilities` die Capabilities der Geräte in der Anlage (für `requires`)
 */
export const ViewList = Type.Object({
  views: Type.Array(ViewInfo),
  capabilities: Type.Array(Type.String()),
  settings: Type.Record(Type.String(), Type.Record(Type.String(), SettingValue)),
});
export type ViewList = Static<typeof ViewList>;

/** Reihenfolge der Dashboard-Karten als `<addon-id>/<element>` */
export const DashboardSettings = Type.Object(
  { order: Type.Array(Type.String({ maxLength: 120 }), { maxItems: 100 }) },
  { additionalProperties: false },
);
export type DashboardSettings = Static<typeof DashboardSettings>;
