// Gerätedetail (`#/devices/<id>`, ab Stufe `read`) nach Entwurf F: Seitenkopf mit „Geräte“,
// Unterzeile, Favorit und „Verlauf“; Statusleiste über die ganze Breite (Kennzahlen, Pille, Modus);
// darunter Karten je Funktion (`cardsOf`): links Vorschau und Strategien, rechts „Im Haus“,
// „Regelung“ und „Benachrichtigungen“; unten der ausblendbare Bereich „Technik“ mit Verbindung und Messwerten. Live über
// `consumers`, `site.live`, `control` und `datapoints`; die Vorschau der Strategien rechnet der
// `PreviewController` mit dem Entwurf der Karte „Strategien“.
import type {
  Asset,
  AssetList,
  BatteryMode,
  CapabilityDef,
  CapabilityList,
  ConsumerList,
  ConsumerStatus,
  ControlSummary,
  DatapointEntry,
  DatapointList,
  DeviceInfo,
  DeviceList,
  DeviceTypeInfo,
  DeviceTypeList,
  EnergyReport,
  EnergyTotals,
  HouseInfo,
  LiveNode,
  Site,
  SiteLive,
  SiteNode,
  StrategyInfo,
  StrategyList,
} from "@voltgate/sdk/schema";
import { hasSwitchOption, type StorageReadings } from "@voltgate/sdk/internal";
import { canSetTarget } from "@voltgate/sdk/view";
import type { NodeOption } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { currentSession } from "../../access.js";
import { viewStore } from "../../addon-loader.js";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { RouteController } from "../../router.js";
import { DEVICES_PATH } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import { afterSnapshot, subscribe } from "../../ws.js";
import "../../slot-host.js";
import "./asset-card.js";
import type { AssetCard } from "./asset-card.js";
import "./connection-card.js";
import "./control-card.js";
import "./datapoints-card.js";
import {
  cardsOf,
  pillOf,
  strategiesFor,
  subtitleOf,
  todayOf,
  type CardKind,
} from "./device-model.js";
import { FavoritesController } from "./favorites.js";
import { DatapointCache } from "./device-view.js";
import "./notifications-card.js";
import "./now-card.js";
import "./order-dialog.js";
import { PreviewController } from "./preview-controller.js";
import "./outlook-card.js";
import "./strategies-card.js";
import type { ExtraSlot, PreviewRequest } from "./strategies-card.js";
import type { LockHint } from "./lock-banner.js";
import "./technik-section.js";
import { deviceLabelOf } from "./type-name.js";

const NS = "shell.devices.detail";

const DETAIL_STYLES = css`
  .detail {
    display: grid;
    gap: var(--voltgate-space-4);
  }
  .columns {
    display: grid;
    gap: var(--voltgate-space-4);
    align-items: start;
  }
  @media (min-width: 900px) {
    .columns {
      grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    }
    .columns.even {
      grid-template-columns: 1fr 1fr;
    }
  }
`;

export class DevicePage extends LitElement {
  static override properties = {
    assets: { state: true },
    house: { state: true },
    devices: { state: true },
    types: { state: true },
    capabilities: { state: true },
    strategies: { state: true },
    totals: { state: true },
    site: { state: true },
    consumers: { state: true },
    live: { state: true },
    batteries: { state: true },
    ordering: { state: true },
    loaded: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles, DETAIL_STYLES];
  declare assets: Asset[];
  declare house: HouseInfo | undefined;
  declare devices: DeviceInfo[];
  declare types: DeviceTypeInfo[];
  declare capabilities: CapabilityDef[];
  declare strategies: StrategyInfo[];
  declare totals: EnergyTotals | undefined;
  /** Abgeleiteter Baum für `storage.actions` und Felder `nodeRef` der Strategien */
  declare site: SiteNode[];
  declare consumers: ConsumerStatus[];
  declare live: LiveNode[];
  declare batteries: Map<string, BatteryMode>;
  declare ordering: boolean;
  declare loaded: boolean;
  declare error: string;
  private readonly route = new RouteController(this);
  private readonly cache = new DatapointCache();
  private readonly favorites = new FavoritesController(this);
  private readonly preview = new PreviewController(this);
  private unsubscribe: (() => void)[] = [];

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    Object.assign(this, { assets: [], house: undefined, devices: [], types: [], capabilities: [] });
    Object.assign(this, { strategies: [], totals: undefined, site: [], consumers: [], live: [] });
    Object.assign(this, { batteries: new Map(), ordering: false, loaded: false, error: "" });
    this.addEventListener("voltgate-devices-changed", () => void this.load());
    this.addEventListener("voltgate-order", () => (this.ordering = true));
    this.addEventListener("voltgate-preview-request", (event) => {
      const { body, savedChanged } = (event as CustomEvent<PreviewRequest>).detail;
      this.preview.request(body, savedChanged);
    });
    this.addEventListener("voltgate-focus-switchable", () => this.focusSwitchable());
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    viewStore.addEventListener("change", this.onViews);
    this.unsubscribe = [
      subscribe("consumers", (p) => (this.consumers = (p as ConsumerList).consumers)),
      subscribe("site.live", (p) => (this.live = (p as SiteLive).nodes)),
      // Geräte oder Haus geändert (auch von anderswo): alles samt Baum neu laden
      subscribe(
        "site",
        afterSnapshot(() => void this.load()),
      ),
      subscribe("control", (p) => this.applyControl(p as ControlSummary | null)),
      subscribe("datapoints", (p) => {
        this.cache.apply((p as DatapointList).datapoints);
        this.requestUpdate();
      }),
    ];
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    viewStore.removeEventListener("change", this.onViews);
    for (const stop of this.unsubscribe) stop();
  }

  private readonly onViews = () => this.requestUpdate();

  /** Id aus `#/devices/<id>` */
  private assetId(): string {
    return this.route.path.split("/")[2] ?? "";
  }

  private current(): Asset | undefined {
    return this.assets.find((asset) => asset.id === this.assetId());
  }

  /** Vorschau nur für Geräte mit passenden Strategien */
  protected override willUpdate(): void {
    const asset = this.current();
    if (!asset || strategiesFor(asset, this.strategies).length === 0) return;
    this.preview.attach(asset.id, canSetTarget(currentSession(), asset));
  }

  override render() {
    const asset = this.current();
    if (!this.loaded) return this.renderLoading();
    if (!asset || !this.house) return this.renderUnknown();
    return html`${this.renderHeader(asset, this.house)}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <div class="detail">
        ${this.renderNow(asset)} ${this.renderColumns(asset)} ${this.renderTechnik(asset)}
      </div>
      ${this.renderOrder()}`;
  }

  /** Vorschau über die ganze Breite, dann zwei Spalten; ohne linke Karten liegen die rechten nebeneinander */
  private renderColumns(asset: Asset) {
    const strategies = strategiesFor(asset, this.strategies).length > 0;
    const { top, left, right } = cardsOf(asset.function, strategies);
    const cards = (kinds: CardKind[]) => kinds.map((kind) => this.renderCard(kind, asset));
    if (left.length === 0) return html`<div class="columns even">${cards(right)}</div>`;
    return html`${cards(top)}
      <div class="columns">
        <div class="stack">${cards(left)}</div>
        <div class="stack">${cards(right)}</div>
      </div>`;
  }

  private renderLoading() {
    return this.error
      ? html`<p class="error" role="alert">${this.error}</p>`
      : html`<p class="hint">${t("shell.loading")}</p>`;
  }

  private renderUnknown() {
    return html`${this.renderBackHeader(t("shell.nav.devices"), "")}
      <voltgate-card data-testid="unknown">
        <p>${t(`${NS}.unknown`)}</p>
        <a href="#${DEVICES_PATH}">${t(`${NS}.toList`)}</a>
      </voltgate-card>`;
  }

  private renderHeader(asset: Asset, house: HouseInfo) {
    const device = this.deviceOf(asset);
    const room = house.rooms.find((each) => each.id === asset.room);
    const subtitle = subtitleOf(room, house.floors, deviceLabelOf(device, this.types), t);
    return this.renderBackHeader(asset.name, subtitle, this.renderFavorite(asset));
  }

  /** „Favorit“ im Seitenkopf, nur mit Sitzung und nicht bei Diensten */
  private renderFavorite(asset: Asset) {
    if (!this.favorites.enabled || asset.function === "service") return nothing;
    const on = this.favorites.has(asset.id);
    return html`<voltgate-button
      slot="actions"
      data-testid="favorite"
      pressed=${on ? "true" : "false"}
      @click=${() => void this.favorites.toggle(asset.id, !on)}
      ><voltgate-star static size="15" ?pressed=${on}></voltgate-star>${t(
        "shell.devices.favorite.label",
      )}</voltgate-button
    >`;
  }

  private renderBackHeader(heading: string, subtitle: string, extra: unknown = nothing) {
    return html`<voltgate-page-header
      heading=${heading}
      subtitle=${subtitle}
      back-href="#${DEVICES_PATH}"
      back-label=${t(`${NS}.back`)}
      theme=${currentTheme()}
    >
      ${extra}
      <voltgate-button slot="actions" icon="chart" collapse href="#/history"
        >${t(`${NS}.history`)}</voltgate-button
      >
    </voltgate-page-header>`;
  }

  private renderCard(kind: CardKind, asset: Asset) {
    switch (kind) {
      case "control":
        return this.renderControl(asset);
      case "outlook":
        return this.renderOutlook(asset);
      case "strategies":
        return this.renderStrategies(asset);
      case "asset":
        return this.renderAsset(asset);
      case "notifications":
        return html`<voltgate-device-notifications-card
          .asset=${asset}
        ></voltgate-device-notifications-card>`;
    }
  }

  private renderControl(asset: Asset) {
    return html`<voltgate-device-control-card
      .asset=${asset}
      .consumer=${this.consumerOf(asset)}
      .consumers=${this.consumers}
      .nodes=${this.nodeOptions()}
      .readings=${this.batteryReadings(asset)}
    ></voltgate-device-control-card>`;
  }

  /** „Im Haus“, für den Admin mit „Darf schalten“ */
  private renderAsset(asset: Asset) {
    return html`<voltgate-asset-card
      .asset=${asset}
      .assets=${this.assets}
      .device=${this.deviceOf(asset)}
      .house=${this.house}
    ></voltgate-asset-card>`;
  }

  private renderNow(asset: Asset) {
    return html`<voltgate-now-card
      .asset=${asset}
      .consumer=${this.consumerOf(asset)}
      .node=${this.live.find((node) => node.id === asset.id)}
      .today=${this.totals ? todayOf(asset, this.totals, this.assets) : null}
      .batteryMode=${this.batteries.get(asset.id) ?? null}
      .entries=${this.cache.forDevice(asset.device)}
      .capabilities=${this.capabilities}
      .pill=${pillOf(asset, this.consumerOf(asset), this.strategyName(asset), t, store.i18n.locale)}
    ></voltgate-now-card>`;
  }

  /** Vorschau der nächsten 24 h, sobald eine aktive Strategie zur Funktion passt */
  private renderOutlook(asset: Asset) {
    const strategies = strategiesFor(asset, this.strategies);
    if (strategies.length === 0) return nothing;
    const { current, saved, drafted, error } = this.preview;
    return html`<voltgate-device-outlook
      .outlook=${current}
      .saved=${saved}
      ?drafted=${drafted}
      ?editable=${canSetTarget(currentSession(), asset)}
      .strategies=${strategies}
      .lock=${this.lockOf(asset)}
      ?muted=${asset.function === "consumer" && !asset.switchable}
      error=${error}
    ></voltgate-device-outlook>`;
  }

  /** Karte „Strategien“, sobald eine aktive Strategie zur Funktion passt (auch ohne Erlaubnis) */
  private renderStrategies(asset: Asset) {
    const strategies = strategiesFor(asset, this.strategies);
    if (strategies.length === 0) return nothing;
    return html`<voltgate-device-strategies
      .asset=${asset}
      .strategies=${strategies}
      .nodes=${this.nodeOptions()}
      .outlook=${this.preview.current}
      ?readonly=${!canSetTarget(currentSession(), asset)}
      ?admin=${this.admin()}
      .lock=${this.lockOf(asset)}
      .extra=${this.extraSlot(asset)}
    ></voltgate-device-strategies>`;
  }

  /**
   * Hinweis bei Verbrauchern ohne „Schalten erlauben“: Admin mit Knopf zum Schalter, sonst Text;
   * ohne Schalter am Gerät gibt es nichts zu erlauben
   */
  private lockOf(asset: Asset): LockHint {
    if (asset.function !== "consumer" || asset.switchable) return null;
    if (!hasSwitchOption(asset.function, this.deviceOf(asset)?.provides ?? [])) return null;
    return this.admin() ? "admin" : "user";
  }

  /** Slot für Views fremder Addons; Speicher mit Knoten des Baums, Verbraucher mit Status */
  private extraSlot(asset: Asset): ExtraSlot | null {
    const storage = asset.function === "storage";
    const props = storage
      ? { storage: this.site.find((node) => node.id === asset.id) }
      : { consumer: this.consumerOf(asset) };
    if (Object.values(props)[0] === undefined) return null;
    return { name: storage ? "storage.actions" : "consumer.actions", props };
  }

  /** Werte von `battery@1` eines Speichers mit Qualität `good` aus dem Cache */
  private batteryReadings(asset: Asset): StorageReadings {
    if (asset.function !== "storage") return {};
    const entries = this.cache
      .forDevice(asset.device)
      .filter((e) => e.capability === "battery@1" && e.quality === "good");
    return Object.fromEntries(entries.map((e) => [e.key, e.value]));
  }

  private nodeOptions(): NodeOption[] {
    return this.site.map((node) => ({ value: node.id, label: node.name, type: node.type }));
  }

  private admin(): boolean {
    return store.info?.session.scope === "admin";
  }

  private focusSwitchable(): void {
    this.renderRoot.querySelector<AssetCard>("voltgate-asset-card")?.focusSwitchable();
  }

  /** Bereich „Technik“ mit Verbindung und Messwerten; ohne Verbindung (Addon entfernt) nichts */
  private renderTechnik(asset: Asset) {
    const device = this.deviceOf(asset);
    if (!device || !this.house) return nothing;
    const entries = this.cache.forDevice(device.id);
    return html`<voltgate-device-technik data-testid="technik">
      ${this.renderConnection(asset, device, this.house, entries)}
      <voltgate-device-datapoints
        .device=${device}
        .capabilities=${this.capabilities}
        .entries=${entries}
      ></voltgate-device-datapoints>
    </voltgate-device-technik>`;
  }

  private renderConnection(
    asset: Asset,
    device: DeviceInfo,
    house: HouseInfo,
    entries: DatapointEntry[],
  ) {
    return html`<voltgate-connection-card
      data-testid="connection"
      .device=${device}
      .asset=${asset}
      .assets=${this.assets}
      .house=${house}
      .types=${this.types}
      .capabilities=${this.capabilities}
      .entries=${entries}
    ></voltgate-connection-card>`;
  }

  private renderOrder() {
    return html`<voltgate-order-dialog
      .consumers=${this.consumers}
      ?open=${this.ordering}
      @voltgate-close=${() => (this.ordering = false)}
    ></voltgate-order-dialog>`;
  }

  private deviceOf(asset: Asset): DeviceInfo | undefined {
    return this.devices.find((device) => device.id === asset.device);
  }

  private consumerOf(asset: Asset): ConsumerStatus | undefined {
    return this.consumers.find((consumer) => consumer.id === asset.id);
  }

  /** Name der Strategie mit aktivem Ziel auf diesem Gerät, sonst `null` */
  private strategyName(asset: Asset): string | null {
    const strategy = this.strategies.find((each) => each.enabledTargets.includes(asset.id));
    return strategy ? t(strategy.name) : null;
  }

  /** Vor dem ersten Regelzyklus kommt `null` */
  private applyControl(summary: ControlSummary | null): void {
    if (!summary) return;
    this.batteries = new Map(summary.batteries.map((each) => [each.storage, each.mode]));
  }

  private load(): Promise<void> {
    return guarded(this, async () => {
      const [assets, house, devices, types, capabilities] = await Promise.all([
        api<AssetList>("/api/v1/assets"),
        api<HouseInfo>("/api/v1/house"),
        api<DeviceList>("/api/v1/devices"),
        api<DeviceTypeList>("/api/v1/device-types"),
        api<CapabilityList>("/api/v1/capabilities"),
      ]);
      Object.assign(this, { assets: assets.assets, house, devices: devices.devices });
      Object.assign(this, { types: types.types, capabilities: capabilities.capabilities });
      await this.loadExtras();
      this.loaded = true;
    });
  }

  /** Strategien, Energie von heute und Baum */
  private async loadExtras(): Promise<void> {
    const [strategies, energy, site] = await Promise.all([
      api<StrategyList>("/api/v1/strategies"),
      api<EnergyReport>("/api/v1/history/energy?period=day"),
      api<Site>("/api/v1/site"),
    ]);
    Object.assign(this, { strategies: strategies.strategies, totals: energy.totals });
    this.site = site.nodes;
  }
}

customElements.define("voltgate-device-page", DevicePage);
