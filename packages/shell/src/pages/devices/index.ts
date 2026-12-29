// Geräte (`#/devices`, ab Stufe `read`): Seitenkopf mit Kopfzahlen, „Reihenfolge“ und „Gerät
// hinzufügen“ (Admin), Banner der Discovery (Admin), Filter nach Etage, Funktion und Suche, Gruppen
// nach Raum (Tabelle bzw. Karten); für den Admin unter „Nicht eingeordnet“ auch aktive Addons ohne
// Gerät. `#/devices/new` (bzw. `#/devices/new/<addon>`) öffnet darüber den Dialog „Gerät hinzufügen“.
// Live über `site.live`, `consumers` und `datapoints`.
import type { AssetFn } from "@voltgate/sdk/internal";
import type {
  AddonInfo,
  AddonList,
  Asset,
  AssetList,
  CapabilityDef,
  CapabilityList,
  ConsumerList,
  ConsumerStatus,
  DatapointList,
  DeviceInfo,
  DeviceList,
  DeviceTypeInfo,
  DeviceTypeList,
  HouseInfo,
  LiveNode,
  SiteLive,
  StrategyInfo,
  StrategyList,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { guarded, guardedOnce } from "../../errors.js";
import { WideController } from "../../media.js";
import { RouteController } from "../../router.js";
import { NEW_DEVICE_PATH, resolveRoute } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import { afterSnapshot, subscribe } from "../../ws.js";
import "../../confirm-dialog.js";
import "./add-dialog.js";
import "./asset-form.js";
import "./device-groups.js";
import type { DeviceLookups } from "./device-groups.js";
import { DatapointCache, datapointDef, mainEntry, valuePlain } from "./device-view.js";
import "./discovery-banner.js";
import {
  filterGroups,
  floorOptions,
  groupAssets,
  headline,
  headlineText,
  idleAddons,
  NO_FILTER,
  type ListFilter,
} from "./list-model.js";
import "./order-dialog.js";
import { deviceLabelOf, searchTextOf } from "./type-name.js";
import { currentSession } from "../../access.js";

/** Ereignisse der Gruppen zu einer Verbindung */
type DeviceEvent = CustomEvent<{ device: DeviceInfo }>;

const LIST_STYLES = css`
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--voltgate-space-2-5);
    margin-bottom: var(--voltgate-space-2);
  }
  .filters voltgate-search {
    flex: 1;
    min-width: 180px;
  }
  .filters select {
    width: auto;
  }
`;

export class DevicesPage extends LitElement {
  static override properties = {
    assets: { state: true },
    house: { state: true },
    devices: { state: true },
    types: { state: true },
    addons: { state: true },
    capabilities: { state: true },
    strategies: { state: true },
    consumers: { state: true },
    live: { state: true },
    filter: { state: true },
    ordering: { state: true },
    assigning: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles, LIST_STYLES];
  declare assets: Asset[];
  declare house: HouseInfo | undefined;
  declare devices: DeviceInfo[];
  declare types: DeviceTypeInfo[];
  /** Nur für den Admin geladen (Namen der Addons ohne Gerät) */
  declare addons: AddonInfo[];
  declare capabilities: CapabilityDef[];
  declare strategies: StrategyInfo[];
  declare consumers: ConsumerStatus[];
  declare live: LiveNode[];
  declare filter: ListFilter;
  declare ordering: boolean;
  /** Verbindung im Dialog „Einordnen“ */
  declare assigning: DeviceInfo | null;
  /** Eine Verbindung wird entfernt */
  declare busy: boolean;
  declare error: string;
  private readonly route = new RouteController(this);
  private readonly media = new WideController(this);
  private readonly cache = new DatapointCache();
  private unsubscribe: (() => void)[] = [];

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    Object.assign(this, { assets: [], house: undefined, devices: [], types: [], capabilities: [] });
    this.addons = [];
    Object.assign(this, { strategies: [], consumers: [], live: [], filter: NO_FILTER });
    Object.assign(this, { ordering: false, assigning: null, busy: false, error: "" });
    this.addEventListener("voltgate-devices-changed", () => void this.load());
    this.addEventListener("voltgate-assign", (e) => this.openAssign(e as DeviceEvent));
    this.addEventListener(
      "voltgate-remove-connection",
      (e) => void this.removeConnection(e as DeviceEvent),
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    this.unsubscribe = [
      // Geräte oder Haus geändert (auch von anderswo): Liste neu laden
      subscribe(
        "site",
        afterSnapshot(() => void this.load()),
      ),
      subscribe("site.live", (p) => (this.live = (p as SiteLive).nodes)),
      subscribe("consumers", (p) => (this.consumers = (p as ConsumerList).consumers)),
      subscribe("datapoints", (p) => {
        this.cache.apply((p as DatapointList).datapoints);
        this.requestUpdate();
      }),
    ];
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    for (const stop of this.unsubscribe) stop();
  }

  private admin(): boolean {
    return store.info?.session.scope === "admin";
  }

  override render() {
    const route = resolveRoute(this.route.path);
    const adding = this.admin() && route.kind === "device-new";
    return html`${this.renderHeader()}
      <div class="stack">
        ${this.admin() ? html`<voltgate-discovery-banner></voltgate-discovery-banner>` : nothing}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <voltgate-card>${this.renderFilters()} ${this.renderGroups()}</voltgate-card>
      </div>
      ${adding ? this.renderAdd(route.addon) : nothing} ${this.renderOrder()} ${this.renderAssign()}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>`;
  }

  private renderAdd(addon: string | undefined) {
    return html`<voltgate-add-dialog addon=${addon ?? ""}></voltgate-add-dialog>`;
  }

  private renderHeader() {
    return html`<voltgate-page-header
      heading=${t("shell.nav.devices")}
      subtitle=${headlineText(headline(this.assets), t)}
      theme=${currentTheme()}
    >
      ${this.admin() ? this.renderActions() : nothing}
    </voltgate-page-header>`;
  }

  private renderActions() {
    return html`<voltgate-button
        slot="actions"
        icon="sort"
        collapse
        @click=${() => (this.ordering = true)}
        >${t("shell.devices.order")}</voltgate-button
      >
      <voltgate-button
        slot="actions"
        variant="primary"
        icon="plus"
        collapse
        href="#${NEW_DEVICE_PATH}"
        >${t("shell.devices.add.title")}</voltgate-button
      >`;
  }

  private renderFilters() {
    const house = this.house;
    const options = floorOptions(house?.floors ?? [], house?.rooms ?? [], this.assets, t);
    return html`<div class="filters">
      ${this.media.wide ? this.renderFloorSwitch(options) : this.renderFloorChips(options)}
      ${this.renderFunctionSelect()}
      <voltgate-search
        label=${t("shell.devices.filter.search")}
        placeholder=${t("shell.devices.filter.search")}
        .value=${this.filter.query}
        @input=${(e: Event) => this.setFilter({ query: (e.target as HTMLInputElement).value })}
      ></voltgate-search>
      ${this.media.wide ? html`<span class="hint">${t("shell.devices.filter.grouped")}</span>` : nothing}
    </div>`;
  }

  private renderFloorSwitch(options: { value: string; label: string }[]) {
    return html`<voltgate-mode-switch
      size="sm"
      label=${t("shell.devices.filter.floor")}
      .options=${options}
      .value=${this.filter.floor}
      @voltgate-change=${(e: CustomEvent<{ value: string }>) => this.setFilter({ floor: e.detail.value })}
    ></voltgate-mode-switch>`;
  }

  private renderFloorChips(options: { value: string; label: string }[]) {
    return html`<div class="chips" role="group" aria-label=${t("shell.devices.filter.floor")}>
      ${options.map(
        (option) =>
          html`<voltgate-chip
            ?selected=${option.value === this.filter.floor}
            @click=${() => this.setFilter({ floor: option.value })}
            >${option.label}</voltgate-chip
          >`,
      )}
    </div>`;
  }

  private renderFunctionSelect() {
    const fns = ["consumer", "producer", "storage", "measurement", "grid", "service"];
    return html`<select
      name="fn"
      aria-label=${t("shell.devices.filter.fn")}
      @change=${(e: Event) => this.setFilter({ fn: (e.target as HTMLSelectElement).value })}
    >
      <option value="all" ?selected=${this.filter.fn === "all"}>
        ${t("shell.devices.filter.fnAll")}
      </option>
      ${fns.map(
        (fn) =>
          html`<option value=${fn} ?selected=${fn === this.filter.fn}>
            ${t(`shell.devices.fn.${fn}`)}
          </option>`,
      )}
    </select>`;
  }

  private renderGroups() {
    const house = this.house;
    if (!house) return html`<p class="hint">${t("shell.loading")}</p>`;
    const suggested = (device: DeviceInfo) => this.suggestedOf(device);
    const { rooms, floors } = house;
    const all = groupAssets(this.assets, rooms, floors, this.devices, suggested, this.idle());
    if (all.length === 0) return html`<p class="hint">${t("shell.devices.filter.none")}</p>`;
    const groups = filterGroups(all, this.filter, (id) =>
      searchTextOf(this.deviceOf(id), this.types),
    );
    if (groups.length === 0) return html`<p class="hint">${t("shell.devices.filter.empty")}</p>`;
    return html`<voltgate-device-groups
      .groups=${groups}
      .lookups=${this.lookups()}
      .wide=${this.media.wide}
      ?busy=${this.busy}
    ></voltgate-device-groups>`;
  }

  /** Für den Admin: aktive Addons mit Gerätetypen, aber ohne Verbindung */
  private idle() {
    if (!this.admin()) return [];
    const name = (id: string) => {
      const addon = this.addons.find((each) => each.id === id);
      return addon ? t(addon.name) : id;
    };
    return idleAddons(this.types, this.devices, name, (key) => t(key));
  }

  private lookups(): DeviceLookups {
    return {
      consumers: new Map(this.consumers.map((each) => [each.id, each])),
      live: new Map(this.live.map((node) => [node.id, node])),
      devices: new Map(this.devices.map((device) => [device.id, device])),
      strategies: this.strategies,
      scope: store.info?.session.scope ?? null,
      session: currentSession(),
      typeName: (id) => this.typeName(id),
      serviceValue: (id) => this.serviceValue(id),
    };
  }

  /** Modell, sonst Typname der Verbindung */
  private typeName(deviceId: string): string {
    return deviceLabelOf(this.deviceOf(deviceId), this.types);
  }

  private deviceOf(deviceId: string): DeviceInfo | undefined {
    return this.devices.find((device) => device.id === deviceId);
  }

  /** Hauptwert eines Dienstes aus den Datenpunkten (z. B. Strompreis) */
  private serviceValue(deviceId: string): string {
    const entry = mainEntry(this.cache.forDevice(deviceId));
    return entry ? valuePlain(entry, datapointDef(this.capabilities, entry)) : "–";
  }

  private renderOrder() {
    return html`<voltgate-order-dialog
      .consumers=${this.consumers}
      ?open=${this.ordering}
      @voltgate-close=${() => (this.ordering = false)}
    ></voltgate-order-dialog>`;
  }

  private renderAssign() {
    const device = this.assigning;
    if (!device || !this.house) return nothing;
    return html`<voltgate-dialog
      open
      width="640"
      heading=${t("shell.devices.form.title", { name: device.name })}
      @voltgate-close=${() => (this.assigning = null)}
    >
      <voltgate-asset-form
        .device=${device}
        .suggested=${this.suggestedOf(device)}
        .assets=${this.assets}
        .rooms=${this.house.rooms}
        .floors=${this.house.floors}
        .circuits=${this.house.circuits}
        @voltgate-assets-created=${this.assigned}
      ></voltgate-asset-form>
    </voltgate-dialog>`;
  }

  /** Vorgeschlagene Geräte des Gerätetyps einer Verbindung (`assets`), sonst keine */
  private suggestedOf(device: DeviceInfo): AssetFn[] {
    const type = this.types.find(
      (each) => each.addon === device.addon && each.type === device.type,
    );
    return type?.assets ?? [];
  }

  private setFilter(patch: Partial<ListFilter>): void {
    this.filter = { ...this.filter, ...patch };
  }

  private openAssign(event: DeviceEvent): void {
    this.assigning = event.detail.device;
  }

  private readonly assigned = () => {
    this.assigning = null;
    this.changed();
  };

  /** Verbindung ohne Gerät entfernen (`DELETE /api/v1/devices/:id`) nach Rückfrage */
  private removeConnection({ detail: { device } }: DeviceEvent): Promise<void> {
    return guardedOnce(this, async () => {
      if (!(await this.confirmRemove(device))) return;
      await api(`/api/v1/devices/${device.id}`, { method: "DELETE" });
      this.changed();
    });
  }

  private confirmRemove(device: DeviceInfo): Promise<boolean> {
    return this.confirm().ask({
      heading: t("shell.devices.removeConnectionTitle", { name: device.name }),
      body: html`<p>${t("shell.devices.removeConnectionIntro")}</p>`,
      confirm: t("shell.devices.removeConnection"),
      danger: true,
    });
  }

  private confirm(): ConfirmDialog {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog;
  }

  /** Neu laden und die Shell informieren (Zähler der Navigation) */
  private changed(): void {
    this.dispatchEvent(new Event("voltgate-devices-changed", { bubbles: true, composed: true }));
  }

  private load(): Promise<void> {
    return guarded(this, async () => {
      const [assets, house, devices, types, capabilities, strategies, addons] = await Promise.all([
        api<AssetList>("/api/v1/assets"),
        api<HouseInfo>("/api/v1/house"),
        api<DeviceList>("/api/v1/devices"),
        api<DeviceTypeList>("/api/v1/device-types"),
        api<CapabilityList>("/api/v1/capabilities"),
        api<StrategyList>("/api/v1/strategies"),
        this.loadAddons(),
      ]);
      Object.assign(this, { assets: assets.assets, house, devices: devices.devices });
      Object.assign(this, { types: types.types, capabilities: capabilities.capabilities });
      Object.assign(this, { strategies: strategies.strategies, addons });
    });
  }

  /** Addons nur für den Admin (Namen unter „Nicht eingeordnet“) */
  private async loadAddons(): Promise<AddonInfo[]> {
    if (!this.admin()) return [];
    return (await api<AddonList>("/api/v1/addons")).addons;
  }
}

customElements.define("voltgate-devices-page", DevicesPage);
