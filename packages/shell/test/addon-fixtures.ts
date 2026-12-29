// Addons und Marketplace-Einträge für Tests der Addon-Seiten
import type { AddonInfo, MarketplaceEntry } from "@voltgate/sdk/schema";

export const addonInfo = (id: string, more: Partial<AddonInfo> = {}): AddonInfo => ({
  ...{ id, version: "1.0.0", name: `${id}.name`, description: `${id}.description` },
  ...{ license: "MIT", categories: ["device"], tier: "official", source: "catalog" },
  ...{ channel: "stable", update: null, updateNotes: null, enabled: true, installedAt: 0 },
  ...{ runtime: "worker", engines: { voltgate: "*" }, dependencies: {}, permissions: {} },
  ...{ confirmRequired: false, hasSettings: false, required: false, strategies: [] },
  status: { state: "running", error: null, restarts: 0, nextRetryAt: null },
  ...more,
});

export const marketplaceEntry = (
  id: string,
  more: Partial<MarketplaceEntry> = {},
): MarketplaceEntry => ({
  ...{ id, catalog: "voltgate", tier: "official", channel: "stable", version: "1.0.0" },
  ...{ name: `${id}.name`, description: `${id}.description`, categories: ["device"] },
  texts: { de: { name: `${id} (de)`, description: `Beschreibung ${id}` } },
  ...{ dependencies: {}, permissions: {}, engines: { voltgate: "*" }, homepage: "" },
  ...{ license: "MIT", status: "available", reason: null, installedVersion: null, isNew: false },
  ...more,
});
