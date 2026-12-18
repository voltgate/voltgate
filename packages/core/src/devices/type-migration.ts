// Verbindungen ersetzter Gerätetypen umschreiben (Manifest `devices[].replaces`)
import { replacedTypes } from "@voltgate/sdk/internal";
import type { AddonManifest } from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";
import type { DeviceRecord, DeviceStore } from "./device-store.js";

/** Umgeschriebene Verbindungen eines Addons; rein, ohne Speicher */
export function replacements(
  records: readonly DeviceRecord[],
  addon: string,
  manifest: AddonManifest,
): DeviceRecord[] {
  const replaced = replacedTypes(manifest);
  if (replaced.size === 0) return [];
  return records.flatMap((record) => {
    const entry = record.addon === addon ? replaced.get(record.type) : undefined;
    if (!entry) return [];
    // Gespeicherte Werte bleiben; der Eintrag überschreibt nur seine Schlüssel
    const config = { ...record.config, ...entry.config };
    return [{ ...record, type: entry.type, config, provides: [...entry.provides] }];
  });
}

/** Schreibt alle Verbindungen eines Addons in einer Transaktion um; idempotent */
export function migrateReplacedTypes(
  store: DeviceStore,
  addon: string,
  manifest: AddonManifest,
  logger: CoreLogger,
): void {
  const records = store.byAddon(addon);
  const before = new Map(records.map((record) => [record.id, record.type]));
  const changes = replacements(records, addon, manifest);
  if (changes.length === 0) return;
  store.retypeAll(changes);
  for (const device of changes)
    logger.info("device type replaced", {
      ...{ addon, device: device.id, from: before.get(device.id), to: device.type },
    });
}
