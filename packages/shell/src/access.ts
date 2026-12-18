// Wer was schalten darf, in der Shell: Sitzung aus `/system/info`, Geräte aus `GET /api/v1/assets`
// (neu gelesen beim Routenwechsel und bei Änderungen am Baum `site`). Dieselbe Regel wie im Core
// (`canSwitch` aus dem SDK).
import { canSetTarget, canSwitch, type SwitchAsset } from "@voltgate/sdk/view";
import type { SessionInfo } from "@voltgate/sdk/schema";
import { store } from "./store.js";

const ANONYMOUS: SessionInfo = { authenticated: false, scope: null, user: null, switchable: [] };

let assets = new Map<string, SwitchAsset>();

/** Sitzung der Shell; bis zur ersten Antwort anonym */
export function currentSession(): SessionInfo {
  return store.info?.session ?? ANONYMOUS;
}

/** Merkt sich die Geräte (aus `GET /api/v1/assets`) und rendert neu */
export function rememberAssets(list: readonly SwitchAsset[]): void {
  assets = new Map(list.map((asset) => [asset.id, asset]));
  store.changed();
}

/** Darf die Sitzung dieses Gerät schalten? */
export function canSwitchAsset(asset: SwitchAsset): boolean {
  return canSwitch(currentSession(), asset);
}

/** Wie `canSwitchAsset` über die ID; unbekannte Geräte nicht */
export function canSwitchId(id: string): boolean {
  const asset = assets.get(id);
  return asset !== undefined && canSwitchAsset(asset);
}

/** Strategie-Ziele des Knotens: Admin immer, sonst wie `canSwitchId` */
export function canSetTargetId(id: string): boolean {
  return canSetTarget(currentSession(), assets.get(id));
}
