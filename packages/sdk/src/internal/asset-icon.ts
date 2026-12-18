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

/** Eigenes Symbol bzw. Standard; ein Verbraucher an einer Wallbox (`charger@1`) bekommt `car` */
export function assetIcon(
  asset: { function: AssetFn; icon: string | null },
  provides: readonly string[] = [],
): string {
  if (asset.icon !== null) return asset.icon;
  if (asset.function === "consumer" && provides.includes("charger@1")) return "car";
  return FUNCTION_ICONS[asset.function];
}
