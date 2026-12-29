// Was ein Addon über den Core lesen und schreiben darf: Standort (Koordinaten mit Berechtigung) und
// Historie (lesen in Grenzen, Import mit Berechtigung)
import { HttpError } from "@voltgate/sdk/internal";
import {
  ADDON_HISTORY_MAX_DAYS,
  type AddonHistoryQuery,
  type HistoryImport,
  type HistoryImportResult,
  type HistorySeries,
  type Location,
} from "@voltgate/sdk/schema";
import type { HistoryService } from "../history/service.js";
import type { CoreLogger } from "../logger.js";
import type { SystemSettingsService } from "../settings/system-settings.js";
import type { AddonStore } from "./store.js";

const DAY_MS = 86_400_000;

export interface AddonAccessOptions {
  store: Pick<AddonStore, "get">;
  system: Pick<SystemSettingsService, "get">;
  history: Pick<HistoryService, "series" | "import">;
  logger: Pick<CoreLogger, "debug">;
}

export class AddonAccessService {
  /** Addons, deren fehlende Berechtigung für Koordinaten schon geloggt ist */
  private readonly withoutCoordinates = new Set<string>();

  constructor(private readonly opts: AddonAccessOptions) {}

  /**
   * Breite und Länge nur mit `permissions.location: "read"`, die Zeitzone immer; die Log-Zeile ohne
   * Berechtigung höchstens einmal je Addon und Start (`notify` fragt nur nach der Zeitzone)
   */
  location(addon: string): Location {
    const { latitude, longitude, timezone } = this.opts.system.get();
    if (this.permissions(addon)?.location === "read")
      return { lat: latitude ?? null, lon: longitude ?? null, timezone };
    this.logWithoutCoordinates(addon);
    return { lat: null, lon: null, timezone };
  }

  /** Nur aggregierte Reihen und höchstens 31 Tage, damit ein Addon den Core nicht ausbremst */
  queryHistory(query: AddonHistoryQuery): HistorySeries {
    const span = query.to - query.from;
    if (span > 0 && span <= ADDON_HISTORY_MAX_DAYS * DAY_MS) return this.opts.history.series(query);
    const message = `Range must be 1 ms to ${ADDON_HISTORY_MAX_DAYS} days`;
    throw new HttpError(422, "invalid-range", message);
  }

  /** Schreiben nur mit `permissions.history: "write"` (beim Aktivieren bestätigt) */
  importHistory(addon: string, batch: HistoryImport): HistoryImportResult {
    if (this.permissions(addon)?.history === "write") return this.opts.history.import(addon, batch);
    const message = 'history.import needs permissions.history "write"';
    throw new HttpError(403, "permission-denied", message, { permission: "history" });
  }

  private permissions(addon: string) {
    return this.opts.store.get(addon).manifest.permissions;
  }

  private logWithoutCoordinates(addon: string): void {
    if (this.withoutCoordinates.has(addon)) return;
    this.withoutCoordinates.add(addon);
    const reason = "permissions.location missing";
    this.opts.logger.debug("location without coordinates", { addon, reason });
  }
}
