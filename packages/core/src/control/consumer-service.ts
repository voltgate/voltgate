// Verbraucher für API, Views und Ausblick: Status, Einschaltschwelle, Vorschau „als ob erlaubt“ sowie
// Modus, Parameter und Reihenfolge ändern. Veröffentlicht das WS-Thema `consumers` nur bei Änderung.
import type { Clock } from "@voltgate/sdk";
import { assetCapability, HttpError } from "@voltgate/sdk/internal";
import type {
  ConsumerDetail,
  ConsumerList,
  ConsumerMode,
  ConsumerStatus,
  ImageCharger,
  ImageConsumer,
  OutlookThreshold,
  SettingValues,
  SiteNode,
} from "@voltgate/sdk/schema";
import type { DeviceManager } from "../devices/device-manager.js";
import type { CoreLogger } from "../logger.js";
import type { EventHub } from "../server/events.js";
import type { SiteService } from "../site/service.js";
import { chargerBounds, outlookThreshold } from "./allocator.js";
import { limitNames } from "./circuits.js";
import type { ConsumerStates } from "./consumer-states.js";
import {
  assertSafeState,
  consumersOf,
  effectiveSettings,
  kindOf,
  type ControlConsumer,
} from "./consumers.js";
import type { ControlStore } from "./control-store.js";
import { chargerInput, isReachable, observationOf } from "./cycle.js";
import type { CycleRunner } from "./cycle-runner.js";
import type { ManualSwitches } from "./manual-switches.js";
import { numberOf, readingOf, type ProcessImage } from "./process-image.js";
import { HOLD_AFTER_MODE_MS, type CommandWriter } from "./write.js";

export const CONSUMERS_TOPIC = "consumers";

export interface ConsumerServiceOptions {
  site: SiteService;
  devices: DeviceManager;
  events: EventHub;
  clock: Clock;
  logger: CoreLogger;
  store: ControlStore;
  states: ConsumerStates;
  manual: ManualSwitches;
  writer: CommandWriter;
  /** Letzter Zyklus: Abbild, Entscheidungen und Vorgaben */
  runner: Pick<CycleRunner, "currentImage" | "decisionOf" | "directiveOf">;
}

export class ConsumerService {
  /** Zuletzt veröffentlichter Status */
  private publishedKey = "";

  constructor(private readonly opts: ConsumerServiceOptions) {}

  /** Verbraucher der Anlage in Prioritätsreihenfolge */
  all(): ControlConsumer[] {
    return consumersOf(this.opts.site.get().nodes, this.opts.store);
  }

  list(): ConsumerList {
    const image = this.opts.runner.currentImage();
    const nodes = this.opts.site.get().nodes;
    const dryRun = this.opts.store.settings().dryRun;
    const list = consumersOf(nodes, this.opts.store).map((c) =>
      this.status(c, nodes, image, dryRun),
    );
    return { dryRun, consumers: list };
  }

  detail(id: string): ConsumerDetail {
    const consumer = this.findStatus(id);
    return {
      consumer,
      settings: effectiveSettings(this.opts.store.consumerSettings(id), consumer.kind),
    };
  }

  /**
   * Einschaltschwelle im Modus Smart mit derselben Formel wie die Verteilung (`outlookThreshold`):
   * aktuelle Einstellungen, gelernte Leistung, Wallbox aus dem letzten Abbild; `null` für unbekannte
   * und nur gemessene Verbraucher
   */
  threshold(id: string): OutlookThreshold | null {
    const consumer = this.controlConsumer(id);
    return consumer ? this.thresholdOf(consumer, this.opts.runner.currentImage()) : null;
  }

  /** Schwelle wie `threshold`, aber mit der Art „als ob erlaubt“ (Vorschau des Gerätedetails) */
  previewThreshold(id: string): OutlookThreshold | null {
    const consumer = this.asIfAllowed(id);
    return consumer ? this.thresholdOf(consumer, this.opts.runner.currentImage()) : null;
  }

  /**
   * Eintrag des Verbrauchers im Abbild der Strategien, wie er mit „Schalten erlauben“ stünde: Art aus
   * der Capability „als ob erlaubt“, Zustand und Leistung aus dem letzten Abbild, bei Wallboxen die
   * Grenzen wie in der Verteilung. Nur für `strategy.outlook`, nie für Regelung oder Befehle
   * (→ ADR-015). Mit Erlaubnis gleich dem echten Eintrag; `null` für unbekannte Verbraucher.
   */
  previewConsumer(id: string): ImageConsumer | null {
    const consumer = this.asIfAllowed(id);
    if (!consumer) return null;
    const image = this.opts.runner.currentImage();
    const charger = isReachable(consumer, image) ? this.previewBounds(consumer, image) : null;
    return this.opts.states.imageConsumer(consumer, image, charger);
  }

  /**
   * Wirkt im nächsten Zyklus; beendet eine Handschaltung, gegenläufige Entscheidungen warten 2 s.
   * Ohne „Schalten erlauben“ (Art `meter`) 409 `switching-not-allowed`. `by`: Urheber fürs Log
   * (Benutzer bzw. `token:<id>`)
   */
  setMode(id: string, mode: ConsumerMode, by?: string): ConsumerStatus {
    if (this.findStatus(id).kind === "meter")
      throw new HttpError(409, "switching-not-allowed", `Switching ${id} is not allowed`, { id });
    this.opts.store.setMode(id, mode);
    this.opts.manual.cancel(id);
    if (mode !== "smart")
      this.opts.writer.hold(id, mode, this.opts.clock.now() + HOLD_AFTER_MODE_MS);
    this.opts.logger.info("consumer mode changed", { consumer: id, mode, ...(by && { by }) });
    this.publish();
    return this.findStatus(id);
  }

  /** „Schalten erlauben“ eines Verbrauchers aus: Modus „Aus“, Handschaltung beenden, kein Befehl */
  disableSwitching(id: string): void {
    if (!this.all().some((c) => c.node.id === id)) return;
    this.opts.store.setMode(id, "off");
    this.opts.manual.cancel(id);
    this.opts.logger.info("consumer mode changed", { consumer: id, mode: "off" });
    this.publish();
  }

  /** Eine neue Nennleistung verwirft die gelernte; ein geleertes Feld behält sie, weil sie dann gilt */
  saveSettings(id: string, settings: SettingValues): ConsumerDetail {
    assertSafeState(this.findStatus(id).kind, settings);
    const before = this.opts.store.consumerSettings(id).nominalPower;
    const { nominalPower } = this.opts.store.saveConsumerSettings(id, settings);
    if (typeof nominalPower === "number" && nominalPower !== before)
      this.opts.states.forgetLearned(id);
    this.opts.logger.info("consumer settings changed", { consumer: id });
    this.publish();
    return this.detail(id);
  }

  /** Prioritäten: alle genannten Verbraucher müssen existieren */
  setOrder(order: readonly string[]): ConsumerList {
    const ids = new Set(this.all().map((c) => c.node.id));
    const unknown = order.filter((id) => !ids.has(id));
    if (unknown.length > 0) throw consumerNotFound(unknown[0] ?? "");
    this.opts.store.setOrder(order);
    this.opts.logger.info("consumer order changed", { order: order.join(",") });
    this.publish();
    return this.list();
  }

  /** Nur bei Änderung veröffentlichen */
  publish(): void {
    const list = this.list();
    const key = JSON.stringify(list);
    if (key === this.publishedKey) return;
    this.publishedKey = key;
    this.opts.events.publish(CONSUMERS_TOPIC, list);
  }

  private controlConsumer(id: string): ControlConsumer | null {
    return this.all().find((each) => each.node.id === id) ?? null;
  }

  /** Verbraucher mit der Art, die er mit „Schalten erlauben“ hätte */
  private asIfAllowed(id: string): ControlConsumer | null {
    const consumer = this.controlConsumer(id);
    const device = consumer?.node.device;
    if (!consumer || device === undefined) return consumer;
    const provides = this.opts.devices.providesMap().get(device);
    const capability = assetCapability("consumer", true, provides);
    if (capability === null) return consumer;
    return { ...consumer, kind: kindOf({ ...consumer.node, capability }) };
  }

  /** Einschaltschwelle mit derselben Formel wie die Verteilung; `null` für nur gemessene */
  private thresholdOf(consumer: ControlConsumer, image: ProcessImage): OutlookThreshold | null {
    const { id } = consumer.node;
    if (consumer.kind === "meter") return null;
    const charger = consumer.kind === "charger" ? chargerInput(image, id) : undefined;
    const learnedPower = this.learnedPower(id);
    return outlookThreshold({ params: consumer.params, learnedPower, charger });
  }

  /** Grenzen einer Wallbox wie in der Verteilung (`chargerBounds`), sonst `null` */
  private previewBounds(consumer: ControlConsumer, image: ProcessImage): ImageCharger | null {
    if (consumer.kind !== "charger") return null;
    const learnedPower = this.learnedPower(consumer.node.id);
    const charger = chargerInput(image, consumer.node.id);
    return chargerBounds({ params: consumer.params, learnedPower, charger });
  }

  private findStatus(id: string): ConsumerStatus {
    const status = this.list().consumers.find((consumer) => consumer.id === id);
    if (!status) throw consumerNotFound(id);
    return status;
  }

  private status(
    consumer: ControlConsumer,
    nodes: readonly SiteNode[],
    image: ProcessImage,
    dryRun: boolean,
  ): ConsumerStatus {
    const { id, name, device } = consumer.node;
    const { kind, priority, manual } = consumer;
    const quality = readingOf(image, id, "meter.power@1", "power")?.quality ?? null;
    return {
      ...{ id, name, kind, device: device ?? null, priority, mode: consumer.baseMode, manual },
      ...this.controlStatus(consumer, image, dryRun, quality),
      ...{ power: observationOf(consumer, image).power, quality },
      current: kind === "charger" ? numberOf(image, id, "charger@1", "current") : null,
      ...{ learnedPower: this.learnedPower(id), circuits: limitNames(nodes, id) },
      sessionEnergy: Math.round(this.opts.states.get(id)?.sessionEnergy ?? 0),
      directive: this.opts.runner.directiveOf(consumer),
      threshold: this.thresholdOf(consumer, image),
    };
  }

  private learnedPower(id: string): number | null {
    return this.opts.states.get(id)?.learnedPower ?? null;
  }

  /** Zustand, Begründung und Erreichbarkeit; nur gemessene Verbraucher ohne Zustand */
  private controlStatus(
    consumer: ControlConsumer,
    image: ProcessImage,
    dryRun: boolean,
    quality: ConsumerStatus["quality"],
  ): Pick<ConsumerStatus, "on" | "reason" | "reachable"> {
    const { id } = consumer.node;
    if (consumer.kind === "meter") return { on: null, reason: null, reachable: quality === "good" };
    const on = dryRun ? this.opts.states.isOn(id) : observationOf(consumer, image).on;
    return {
      on,
      reason: this.opts.runner.decisionOf(id)?.reason ?? null,
      reachable: isReachable(consumer, image),
    };
  }
}

function consumerNotFound(id: string): HttpError {
  return new HttpError(404, "consumer-not-found", `Consumer ${id} not found`, { id });
}
