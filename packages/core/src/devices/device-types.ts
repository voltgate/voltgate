// Gerätetypen aus den Manifesten installierter Addons
import type { DeviceTypeDef, DeviceTypeInfo, SettingsSchema } from "@voltgate/sdk/schema";
import type { AddonStore, InstalledAddon } from "../addons/store.js";
import { DeviceError } from "./errors.js";

/** Standard-Abfrageintervall, wenn weder Config noch Manifest eines nennen */
const DEFAULT_POLL_S = 10;
/** Untergrenze für die Alterung */
const MIN_STALE_S = 30;

export interface ResolvedType {
  addon: InstalledAddon;
  def: DeviceTypeDef;
  schema: SettingsSchema;
}

export function listDeviceTypes(store: AddonStore): DeviceTypeInfo[] {
  return store.list().flatMap((addon) =>
    (addon.manifest.devices ?? []).map((def) => ({
      addon: addon.manifest.id,
      type: def.type,
      name: def.name,
      ...(def.description ? { description: def.description } : {}),
      ...(def.recommended ? { recommended: true } : {}),
      provides: def.provides,
      config: def.config ?? { fields: [] },
      ...(def.assets ? { assets: def.assets } : {}),
      addonEnabled: addon.enabled,
    })),
  );
}

export function resolveType(store: AddonStore, addonId: string, type: string): ResolvedType {
  const addon = store.find(addonId);
  const def = addon?.manifest.devices?.find((each) => each.type === type);
  if (!addon || !def) {
    throw new DeviceError("device-type-unknown", `Unknown device type ${addonId}/${type}`, {
      addon: addonId,
      type,
    });
  }
  return { addon, def, schema: def.config ?? { fields: [] } };
}

/** `staleAfter` laut Manifest, sonst 3 × Abfrageintervall (Config vor Manifest), mindestens 30 s */
export function staleAfterMs(def: DeviceTypeDef, config: Record<string, unknown>): number {
  const poll = typeof config.pollInterval === "number" ? config.pollInterval : def.pollInterval;
  const seconds = def.staleAfter ?? 3 * (poll ?? DEFAULT_POLL_S);
  return Math.max(MIN_STALE_S, seconds) * 1000;
}

/**
 * Wirksame Capabilities einer Verbindung: erkannt beim Test ∩ Typ, ohne Erkennung die des Typs.
 * Nimmt ein Addon-Update eine Capability aus dem Typ, gilt sie auch für gespeicherte nicht mehr.
 */
export function effectiveProvides(
  record: { provides: readonly string[] | null },
  def: DeviceTypeDef,
): string[] {
  if (record.provides === null) return [...def.provides];
  return record.provides.filter((capability) => def.provides.includes(capability));
}

/** Erste Capability außerhalb des Typs, `""` für eine leere Liste bei einem Typ mit Capabilities */
export function providesViolation(def: DeviceTypeDef, provides: readonly string[]): string | null {
  const foreign = provides.find((capability) => !def.provides.includes(capability));
  if (foreign !== undefined) return foreign;
  return provides.length === 0 && def.provides.length > 0 ? "" : null;
}

/** 422 `provides-invalid` mit `details.capability`, wenn die Liste nicht zum Typ passt */
export function checkProvides(def: DeviceTypeDef, provides: readonly string[]): void {
  const capability = providesViolation(def, provides);
  if (capability === null) return;
  throw new DeviceError("provides-invalid", `Invalid provides for ${def.type}: "${capability}"`, {
    type: def.type,
    capability,
  });
}
