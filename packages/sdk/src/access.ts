// Wer welches Gerät schalten darf: eine Regel für Core, Shell und Views. Schaltbar ist ein
// Verbraucher mit „Schalten erlauben“ oder ein Speicher; die Sitzung braucht alle Rechte ("all")
// oder eine Freigabe für das Gerät.
import { type AssetFn, hasSwitchOption } from "./internal/asset-capability.js";
import type { NotificationKind } from "./schema/notifications.js";

/** Teil der Sitzung, den die Regel braucht (`SessionInfo`) */
export interface SwitchSession {
  scope?: "read" | "control" | "admin" | null;
  /** `"all"` = alle Geräte mit Erlaubnis, sonst die IDs der freigegebenen Geräte */
  switchable: "all" | readonly string[];
  /** Benutzer der Sitzung; `null`/fehlend bei Tokens und ohne Anmeldung */
  user?: object | null;
}

/** Teil des Geräts, den die Regel braucht (`Asset`) */
export interface SwitchAsset {
  id: string;
  function: AssetFn;
  switchable: boolean;
}

/** Darf diese Sitzung das Gerät schalten (Modus, Befehle)? Erlaubnis vor Freigabe */
export function canSwitch(session: SwitchSession, asset: SwitchAsset): boolean {
  const permitted =
    asset.switchable && (asset.function === "consumer" || asset.function === "storage");
  if (!permitted) return false;
  return session.switchable === "all" || session.switchable.includes(asset.id);
}

/**
 * Darf diese Sitzung Strategie-Ziele des Knotens setzen? Stufe `admin` immer (auch Kreise und
 * Verbraucher ohne Erlaubnis), sonst nur eine Benutzer-Sitzung an einem Gerät, das sie schalten
 * darf (Tokens `control` setzen keine Ziele)
 */
export function canSetTarget(session: SwitchSession, asset?: SwitchAsset): boolean {
  if (session.scope === "admin") return true;
  return Boolean(session.user) && asset !== undefined && canSwitch(session, asset);
}

/**
 * Darf diese Sitzung die Meldung eines Geräts einstellen? „Gestartet“ und „Fertig“ jeder angemeldete
 * Benutzer an jedem Gerät (eine Waschmaschine ohne Schalter ist nicht freigebbar), alles andere nur
 * Stufe `admin`; Tokens ohne `admin` und ohne Anmeldung nie
 */
export function canSetNotification(session: SwitchSession, kind: NotificationKind): boolean {
  if (session.scope === "admin") return true;
  return Boolean(session.user) && (kind === "started" || kind === "finished");
}

/** Lässt sich das Gerät freigeben? Verbraucher mit Schalter bzw. Wallbox und Speicher */
export function grantable(fn: AssetFn, provides: readonly string[]): boolean {
  return fn === "storage" || hasSwitchOption(fn, provides);
}
