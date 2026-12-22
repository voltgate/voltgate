// Ausblick eines Verbrauchers bzw. Speichers für das Popup der Übersicht (`GET …/assets/:id/outlook`):
// Begründung der Regelung jetzt, Einschaltschwelle wie im Allocator, Erlaubnis, Speichermodus und
// die geplanten Zeiten der Strategien mit aktivem Ziel auf dem Gerät (30 s je Gerät vorgehalten).
// Keine Vorhersage des PV-Überschusses: Eine Schätzung ohne Priorität und Speicher wäre oft falsch.
import type { Clock } from "@voltgate/sdk";
import { HttpError } from "@voltgate/sdk/internal";
import type { AssetOutlook, OutlookStrategy, OutlookSwitching } from "@voltgate/sdk/schema";
import type { AssetService } from "../assets/asset-service.js";
import type { SiteService } from "../site/service.js";
import type { ControlService } from "./service.js";
import type { StrategyService } from "./strategies.js";
import { OUTLOOK_SPAN_MS } from "./strategy-outlook.js";

export { OUTLOOK_SPAN_MS } from "./strategy-outlook.js";

/** So lange gilt der Ausblick der Strategien eines Geräts */
export const OUTLOOK_CACHE_MS = 30_000;

export interface OutlookServiceOptions {
  assets: Pick<AssetService, "get" | "switching">;
  control: Pick<ControlService, "consumers" | "threshold" | "batteryDecision">;
  strategies: Pick<StrategyService, "outlook">;
  site: Pick<SiteService, "get">;
  clock: Clock;
}

/** Teil des Ausblicks, der von der Funktion des Geräts abhängt */
type FunctionPart = Pick<AssetOutlook, "mode" | "manual" | "reason" | "threshold" | "battery">;

export class OutlookService {
  /** Ausblick der Strategien je Gerät mit Zeitpunkt */
  private readonly cache = new Map<string, { at: number; strategies: OutlookStrategy[] }>();

  constructor(private readonly opts: OutlookServiceOptions) {}

  /** Ausblick eines Verbrauchers bzw. Speichers; 404 `asset-not-found`, 422 `outlook-unsupported` */
  async outlook(id: string): Promise<AssetOutlook> {
    const fn = this.opts.assets.get(id).function;
    if (fn !== "consumer" && fn !== "storage") throw outlookUnsupported(id, fn);
    const now = this.opts.clock.now();
    const switching = this.opts.assets.switching(id);
    const part = fn === "consumer" ? this.consumerPart(id, switching) : this.storagePart(id);
    return {
      ...{ asset: id, function: fn, from: now, to: now + OUTLOOK_SPAN_MS, switching },
      ...part,
      strategies: switching === "allowed" ? await this.strategiesOf(id, now) : [],
    };
  }

  /** Modus, Handschaltung und Begründung; die Schwelle nur mit Erlaubnis */
  private consumerPart(id: string, switching: OutlookSwitching): FunctionPart {
    const status = this.opts.control.consumers().consumers.find((each) => each.id === id);
    return {
      ...{ mode: status?.mode ?? null, manual: status?.manual ?? null },
      reason: status?.reason ?? null,
      threshold: switching === "allowed" ? this.opts.control.threshold(id) : null,
      battery: null,
    };
  }

  /** Modus und Begründung des Speichers, solange eine Strategie ihn führt */
  private storagePart(id: string): FunctionPart {
    const battery = this.opts.control.batteryDecision(id);
    return { mode: null, manual: null, reason: null, threshold: null, battery };
  }

  /** Strategien mit aktivem Ziel auf dem Gerät in der Reihenfolge `control.strategyOrder` */
  private async strategiesOf(id: string, now: number): Promise<OutlookStrategy[]> {
    const cached = this.cache.get(id);
    if (cached && now - cached.at < OUTLOOK_CACHE_MS && now >= cached.at) return cached.strategies;
    const strategies = await this.opts.strategies.outlook(this.opts.site.get().nodes, id, now);
    this.cache.set(id, { at: now, strategies });
    this.forgetOld(now);
    return strategies;
  }

  /** Abgelaufene Einträge entfernen, damit der Cache nicht wächst */
  private forgetOld(now: number): void {
    for (const [id, entry] of this.cache)
      if (now - entry.at >= OUTLOOK_CACHE_MS) this.cache.delete(id);
  }
}

function outlookUnsupported(id: string, fn: string): HttpError {
  return new HttpError(422, "outlook-unsupported", `No outlook for ${id} (${fn})`, {
    id,
    function: fn,
  });
}
