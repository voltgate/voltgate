// Ausblick eines Verbrauchers bzw. Speichers für das Popup der Übersicht (`GET …/assets/:id/outlook`):
// Begründung der Regelung jetzt, Einschaltschwelle wie im Allocator, Erlaubnis, Speichermodus und
// die geplanten Zeiten der Strategien mit aktivem Ziel auf dem Gerät (30 s je Gerät vorgehalten),
// dazu Preise, PV-Prognose und die erwartete Leistung.
// Vorschau des Gerätedetails (`POST …/outlook/preview`): dasselbe mit Entwürfen der Ziele, ohne
// Cache und unabhängig von „Schalten erlauben“; ohne Erlaubnis bekommen die Strategien eine Kopie
// des Abbilds, in der das Gerät so steht, wie es mit Erlaubnis stünde. Die Kopie erreicht nur
// `strategy.outlook`, nie `evaluate`, die Verteilung oder Geräte (→ ADR-015, ADR-037).
// Keine Vorhersage des PV-Überschusses: Eine Schätzung ohne Priorität und Speicher wäre oft falsch.
import type { Clock } from "@voltgate/sdk";
import { HttpError } from "@voltgate/sdk/internal";
import type {
  AssetOutlook,
  ConsumerKind,
  OutlookPreviewBody,
  OutlookStrategy,
  OutlookSwitching,
  SiteNode,
  StrategyImage,
} from "@voltgate/sdk/schema";
import type { AssetService } from "../assets/asset-service.js";
import type { SiteService } from "../site/service.js";
import type { ControlService } from "./service.js";
import { strategyNotFound, type StrategyService, type TargetDrafts } from "./strategies.js";
import { clipSeries, OUTLOOK_SPAN_MS } from "./strategy-outlook.js";
import { draftTarget } from "./strategy-targets.js";

export { OUTLOOK_SPAN_MS } from "./strategy-outlook.js";

/** So lange gilt der Ausblick der Strategien eines Geräts */
export const OUTLOOK_CACHE_MS = 30_000;

export interface OutlookServiceOptions {
  assets: Pick<AssetService, "get" | "switching">;
  control: Pick<
    ControlService,
    "consumers" | "threshold" | "batteryDecision" | "previewConsumer" | "previewThreshold"
  >;
  strategies: Pick<StrategyService, "outlook" | "preview" | "image" | "find">;
  site: Pick<SiteService, "get">;
  clock: Clock;
}

/** Teil des Ausblicks, der von der Funktion des Geräts abhängt */
type FunctionPart = Pick<AssetOutlook, "mode" | "manual" | "reason" | "threshold" | "battery">;

/** Funktionen mit Ausblick */
type OutlookFunction = AssetOutlook["function"];

/** Capability des Knotens zur Art „als ob erlaubt“ */
const CAPABILITY_OF: Record<ConsumerKind, string> = {
  switch: "switch@1",
  charger: "charger@1",
  meter: "meter.power@1",
};

export class OutlookService {
  /** Ausblick der Strategien je Gerät mit Zeitpunkt */
  private readonly cache = new Map<string, { at: number; strategies: OutlookStrategy[] }>();
  /** Zählt `forget`: erkennt Antworten, die eine Änderung überholt hat */
  private changes = 0;

  constructor(private readonly opts: OutlookServiceOptions) {}

  /** Ausblick eines Verbrauchers bzw. Speichers; 404 `asset-not-found`, 422 `outlook-unsupported` */
  async outlook(id: string): Promise<AssetOutlook> {
    const fn = this.functionOf(id);
    const now = this.opts.clock.now();
    const base = this.base(id, fn, now);
    const allowed = base.switching === "allowed";
    return { ...base, strategies: allowed ? await this.strategiesOf(id, now) : [] };
  }

  /**
   * Vorschau mit Entwürfen (`<addon>/<id>` → Ziel); ohne Eintrag gilt das gespeicherte Ziel. Fehler
   * wie `outlook`, dazu 404 `strategy-not-found`, 422 `strategy-target-invalid`/`settings-invalid`
   */
  async preview(id: string, targets: OutlookPreviewBody["targets"]): Promise<AssetOutlook> {
    const fn = this.functionOf(id);
    const nodes = this.opts.site.get().nodes;
    const drafts = this.draftsOf(id, targets, nodes);
    const now = this.opts.clock.now();
    const image = this.previewImage(id, fn);
    const strategies = await this.opts.strategies.preview({ nodes, node: id, now, drafts, image });
    return { ...this.base(id, fn, now), strategies };
  }

  /**
   * Vorgehaltenen Ausblick eines Geräts verwerfen (geänderte Ziele), mit `null` den aller Geräte (neue
   * Reihenfolge). Antworten, die noch unterwegs sind, kommen nicht mehr in den Cache
   */
  forget(id: string | null): void {
    this.changes++;
    if (id === null) this.cache.clear();
    else this.cache.delete(id);
  }

  private functionOf(id: string): OutlookFunction {
    const fn = this.opts.assets.get(id).function;
    if (fn !== "consumer" && fn !== "storage") throw outlookUnsupported(id, fn);
    return fn;
  }

  /** Alles außer den Strategien */
  private base(id: string, fn: OutlookFunction, now: number): Omit<AssetOutlook, "strategies"> {
    const switching = this.opts.assets.switching(id);
    const part = fn === "consumer" ? this.consumerPart(id, switching) : this.storagePart(id);
    const power = fn === "consumer" ? this.powerOf(id) : null;
    return {
      ...{ asset: id, function: fn, from: now, to: now + OUTLOOK_SPAN_MS, switching },
      ...part,
      ...this.series(now),
      power,
    };
  }

  /** Erwartete Leistung: eine Wallbox mit ihren aktuellen Phasen, die Schwelle gilt für den Start */
  private powerOf(id: string): number | null {
    const { control } = this.opts;
    const charger = control.previewConsumer(id)?.charger;
    return charger?.minPower ?? control.previewThreshold(id)?.need ?? null;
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

  /** Preise und PV-Prognose aus dem Abbild des letzten Zyklus, auf 24 h geschnitten */
  private series(now: number): Pick<AssetOutlook, "prices" | "pv"> {
    const image = this.opts.strategies.image();
    const to = now + OUTLOOK_SPAN_MS;
    const { tariff, forecast } = image ?? { tariff: null, forecast: null };
    return {
      prices: tariff && { slots: clipSeries(tariff.slots, now, to), currency: tariff.currency },
      pv: forecast && { slots: clipSeries(forecast.slots, now, to) },
    };
  }

  /** Entwürfe geprüft wie beim Speichern; ein Schlüssel ohne `/` ist keine Strategie */
  private draftsOf(
    node: string,
    targets: OutlookPreviewBody["targets"],
    nodes: readonly SiteNode[],
  ): TargetDrafts {
    const drafts = new Map<string, ReturnType<typeof draftTarget>>();
    for (const [key, body] of Object.entries(targets)) {
      const slash = key.indexOf("/");
      if (slash <= 0) throw strategyNotFound(key);
      const ids = { addon: key.slice(0, slash), id: key.slice(slash + 1), node };
      drafts.set(key, draftTarget(this.opts.strategies, ids, body, nodes));
    }
    return drafts;
  }

  /** Abbild des letzten Zyklus; ein Verbraucher steht darin wie mit „Schalten erlauben“ */
  private previewImage(id: string, fn: OutlookFunction): StrategyImage | null {
    const image = this.opts.strategies.image();
    const consumer = fn === "consumer" ? this.opts.control.previewConsumer(id) : null;
    if (!image || !consumer) return image;
    const known = image.consumers.some((each) => each.id === id);
    const capability = CAPABILITY_OF[consumer.kind];
    return {
      ...image,
      consumers: known
        ? image.consumers.map((each) => (each.id === id ? consumer : each))
        : [...image.consumers, consumer],
      nodes: image.nodes.map((node) => (node.id === id ? { ...node, capability } : node)),
    };
  }

  /** Strategien mit aktivem Ziel auf dem Gerät in der Reihenfolge `control.strategyOrder` */
  private async strategiesOf(id: string, now: number): Promise<OutlookStrategy[]> {
    const cached = this.cache.get(id);
    if (cached && now - cached.at < OUTLOOK_CACHE_MS && now >= cached.at) return cached.strategies;
    const { changes } = this;
    const strategies = await this.opts.strategies.outlook(this.opts.site.get().nodes, id, now);
    if (changes === this.changes) this.cache.set(id, { at: now, strategies });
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
