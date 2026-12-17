// Schattenbetrieb: Beginn des Probelaufs merken (beim Einschalten bzw. beim ersten Start im
// Probelauf), sein Ende beim Ausschalten, und für Übersicht und Einstellungen zusammenfassen
import { MIGRATION_GUIDE_URL } from "@voltgate/sdk/internal";
import type { ShadowStatus } from "@voltgate/sdk/schema";
import type { ControlStore } from "./control-store.js";
import { LOG_RETENTION_MS, type DecisionLog } from "./decision-log.js";

const DAY_MS = 86_400_000;

/** Probelauf ohne Beginn → jetzt, Ende vergessen; ohne Probelauf → Beginn vergessen, Ende merken */
export function trackShadow(store: ControlStore, now: number): void {
  const { dryRun } = store.settings();
  const since = store.shadowSince();
  if (dryRun && since === null) {
    store.setShadowSince(now);
    store.setShadowEnded(null);
  }
  if (!dryRun && since !== null) {
    store.setShadowSince(null);
    store.setShadowEnded(now);
  }
}

export function shadowStatus(store: ControlStore, log: DecisionLog, now: number): ShadowStatus {
  const { dryRun } = store.settings();
  const since = dryRun ? store.shadowSince() : null;
  return {
    dryRun,
    since,
    endedAt: dryRun ? null : store.shadowEnded(),
    days: since === null ? 0 : Math.max(0, Math.floor((now - since) / DAY_MS)),
    decisions: log.list({ since: now - LOG_RETENTION_MS }).length,
    guide: MIGRATION_GUIDE_URL,
  };
}
