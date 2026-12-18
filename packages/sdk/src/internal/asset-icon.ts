// Symbol eines Geräts: das eigene, sonst der Standard der Funktion (Wallbox als Auto)
import type { AssetFn } from "./asset-capability.js";

const FUNCTION_ICONS: Record<AssetFn, string> = {
  grid: "grid",
  producer: "sun",
  storage: "battery",
  consumer: "plug",
  measurement: "gauge",
  service: "tag",
};

/** Symbole von Diensten nach der Capability, die sie liefern (erste passende gewinnt) */
const SERVICE_ICONS: readonly (readonly [string, string])[] = [
  ["weather@1", "cloud"],
  ["forecast.pv@1", "cloudsun"],
];

/**
 * Eigenes Symbol bzw. Standard; ein Verbraucher an einer Wallbox (`charger@1`) bekommt `car`, ein
 * Dienst das Symbol seiner Capability (Wetter, PV-Prognose)
 */
export function assetIcon(
  asset: { function: AssetFn; icon: string | null },
  provides: readonly string[] = [],
): string {
  if (asset.icon !== null) return asset.icon;
  if (asset.function === "consumer" && provides.includes("charger@1")) return "car";
  if (asset.function === "service") {
    const match = SERVICE_ICONS.find(([capability]) => provides.includes(capability));
    if (match) return match[1];
  }
  return FUNCTION_ICONS[asset.function];
}
