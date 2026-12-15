// Capabilities des Cores und der installierten Addons (`capabilities` im Manifest)
import { CORE_CAPABILITIES, type CapabilityDef } from "@voltgate/sdk/schema";
import type { AddonStore } from "../addons/store.js";
import { DeviceError } from "./errors.js";

export class CapabilityRegistry {
  constructor(private readonly store: AddonStore) {}

  list(): CapabilityDef[] {
    const own = this.store.list().flatMap((addon) => addon.manifest.capabilities ?? []);
    return [...CORE_CAPABILITIES, ...own];
  }

  find(id: string): CapabilityDef | undefined {
    return this.list().find((capability) => capability.id === id);
  }

  get(id: string): CapabilityDef {
    const capability = this.find(id);
    if (!capability) throw unknownCapability(id);
    return capability;
  }

  /** Unbekannte Capabilities (z. B. einer fehlenden Abhängigkeit) werden abgelehnt */
  assertKnown(ids: string[]): void {
    const known = new Set(this.list().map((capability) => capability.id));
    const missing = ids.find((id) => !known.has(id));
    if (missing) throw unknownCapability(missing);
  }
}

function unknownCapability(id: string): DeviceError {
  return new DeviceError("capability-unknown", `Unknown capability ${id}`, { capability: id });
}
