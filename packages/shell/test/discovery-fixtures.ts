// Funde und Vorschläge der Suche im Netzwerk für Tests von Banner und „Gerät hinzufügen“
import type { DiscoveryEntry, DiscoveryList, DiscoverySuggestion } from "@voltgate/sdk/schema";

export const SERVICE = { type: "_shelly._tcp", name: "shelly-1" };

export const foundEntry = (id: string, more: Partial<DiscoveryEntry> = {}): DiscoveryEntry => ({
  ...{ id, addon: "shelly", type: "plug", name: `Plug ${id}`, host: "192.0.2.10", found: 0 },
  ...{ config: { host: "192.0.2.10" }, details: {} },
  ...more,
});

export const suggestion = (
  action: DiscoverySuggestion["action"],
  more: Partial<DiscoverySuggestion> = {},
): DiscoverySuggestion => ({
  ...{ id: `shelly:${action}`, addon: "shelly", action, catalog: "voltgate", tier: "official" },
  ...{
    name: "shelly.name",
    texts: { de: { name: "Shelly", description: "Steckdosen" } },
    found: 0,
  },
  service: { ...SERVICE, host: "shelly-1.local", addresses: ["192.0.2.10"] },
  ...more,
});

export const discoveryList = (
  entries: DiscoveryEntry[] = [],
  suggestions: DiscoverySuggestion[] = [],
): DiscoveryList => ({ entries, suggestions, scanning: false, lastScan: 0 });
