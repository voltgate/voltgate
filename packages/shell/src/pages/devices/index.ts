// Geräte (#/devices, nur Admin): Liste mit Capabilities, Zustand und Hauptwert (live über WS `datapoints`),
// dazu Anlegen (auch mit Gerätetypen aus dem Marketplace), Bearbeiten und die Detailansicht.
// Nach Anlegen, Ändern und Löschen meldet die Seite `voltgate-devices-changed` (Zähler der Navigation).
import type {
  CapabilityDef,
  CapabilityList,
  DatapointList,
  DeviceInfo,
  DeviceList,
  DeviceTypeInfo,
  DeviceTypeList,
  DiscoveryEntry,
  MarketplaceCatalogError,
  MarketplaceDeviceType,
  MarketplaceDeviceTypeList,
} from "@voltgate/sdk/schema";
import type { DeviceOption } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import { subscribe } from "../../ws.js";
import "../login.js";
import "./device-detail.js";
import "./device-inbox.js";
import "./device-editor.js";
import type { InboxAdd } from "./device-inbox.js";
import {
  capabilityName,
  datapointDef,
  DatapointCache,
  mainEntry,
  qualityBadge,
  STATE_VARIANT,
  valueTemplate,
} from "./device-view.js";

type View =
  | { kind: "list" }
  | { kind: "add"; preset?: DiscoveryEntry }
  | { kind: "edit" | "detail"; id: string };

export class DevicesPage extends LitElement {
  static override properties = {
    devices: { state: true },
    types: { state: true },
    capabilities: { state: true },
    offers: { state: true },
    offerErrors: { state: true },
    offersError: { state: true },
    view: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      ul.devices {
        list-style: none;
        padding: 0;
        margin: 0 0 var(--voltgate-space-4);
        display: grid;
        gap: var(--voltgate-space-3);
      }
      ul.devices > li + li {
        border-top: 1px solid var(--voltgate-color-border);
        padding-top: var(--voltgate-space-3);
      }
      .head,
      .chips,
      .value {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
      }
      .chips {
        margin: var(--voltgate-space-2) 0;
      }
      .value {
        font-size: var(--voltgate-font-size-lg);
      }
      button.name {
        font: inherit;
        font-weight: 600;
        padding: 0;
        border: 0;
        background: none;
        color: var(--voltgate-color-primary);
        cursor: pointer;
        text-align: left;
      }
    `,
  ];
  declare devices: DeviceInfo[];
  declare types: DeviceTypeInfo[];
  declare capabilities: CapabilityDef[];
  declare offers: MarketplaceDeviceType[];
  declare offerErrors: MarketplaceCatalogError[];
  /** Fehler der Anfrage nach Marketplace-Typen (nur als Hinweis) */
  declare offersError: string;
  declare view: View;
  declare error: string;
  private readonly cache = new DatapointCache();
  private unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
    this.devices = [];
    this.types = [];
    this.capabilities = [];
    this.offers = [];
    this.offerErrors = [];
    this.offersError = "";
    this.view = { kind: "list" };
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    this.unsubscribe = subscribe("datapoints", (payload) =>
      this.applyValues(payload as DatapointList),
    );
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubscribe?.();
  }

  override render() {
    if (store.info?.session.scope !== "admin")
      return html`<voltgate-login-page></voltgate-login-page>`;
    return html`${this.renderHeader()}
      <div class="stack">
        ${this.renderView()}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>`;
  }

  private renderHeader() {
    const canAdd = this.types.length > 0 || this.offers.length > 0;
    const add = html`<voltgate-button
      slot="actions"
      variant="primary"
      icon="plus"
      ?disabled=${!canAdd}
      @click=${() => (this.view = { kind: "add" })}
      >${t("shell.devices.add")}</voltgate-button
    >`;
    return html`<voltgate-page-header heading=${t("shell.nav.devices")} theme=${currentTheme()}>
      ${this.view.kind === "list" ? add : nothing}
    </voltgate-page-header>`;
  }

  private renderView() {
    const view = this.view;
    if (view.kind === "add" || view.kind === "edit") {
      return html`<voltgate-device-editor
        .types=${this.types}
        .offers=${this.offers}
        .offerErrors=${this.offerErrors}
        .device=${view.kind === "edit" ? this.find(view.id) : undefined}
        .preset=${view.kind === "add" ? view.preset : undefined}
        .deviceOptions=${this.deviceOptions()}
        @saved=${(event: CustomEvent<DeviceInfo>) => this.saved(event.detail)}
        @installed=${() => void this.load()}
        @close=${() => this.back(view)}
      ></voltgate-device-editor>`;
    }
    const device = view.kind === "detail" ? this.find(view.id) : undefined;
    return device ? this.renderDetail(device) : this.renderList();
  }

  private renderDetail(device: DeviceInfo) {
    return html`<voltgate-device-detail
      .device=${device}
      .typeName=${this.typeName(device)}
      .entries=${this.cache.forDevice(device.id)}
      .capabilities=${this.capabilities}
      @edit=${() => (this.view = { kind: "edit", id: device.id })}
      @changed=${this.changed}
      @close=${() => (this.view = { kind: "list" })}
    ></voltgate-device-detail>`;
  }

  private renderList() {
    return html`<voltgate-device-inbox
        .types=${this.types}
        @add=${(event: CustomEvent<InboxAdd>) => void this.addFromInbox(event.detail)}
      ></voltgate-device-inbox>
      ${this.renderDevices()}`;
  }

  private renderDevices() {
    const canAdd = this.types.length > 0 || this.offers.length > 0;
    return html`<voltgate-card heading=${t("shell.devices.title")}>
      ${
        this.devices.length === 0
          ? html`<p class="hint">${t("shell.devices.empty")}</p>`
          : html`<ul class="devices">
              ${this.devices.map((device) => this.renderDevice(device))}
            </ul>`
      }
      ${canAdd ? nothing : html`<p class="hint">${t("shell.devices.noTypes")}</p>`}
      ${this.renderOffersError()}
    </voltgate-card>`;
  }

  private renderOffersError() {
    if (!this.offersError) return nothing;
    return html`<p class="hint" role="note">
      ${t("shell.devices.offer.failed", { error: this.offersError })}
    </p>`;
  }

  private renderDevice(device: DeviceInfo) {
    const open = () => (this.view = { kind: "detail", id: device.id });
    return html`<li data-device=${device.id}>
      <div class="head">
        <button class="name" @click=${open}>${device.name}</button>
        <span class="hint">${this.typeName(device)}</span>
        <voltgate-badge variant=${STATE_VARIANT[device.status.state]} data-testid="state"
          >${t(`core.device.state.${device.status.state}`)}</voltgate-badge
        >
      </div>
      <div class="chips">
        ${device.provides.map(
          (id) => html`<voltgate-badge>${capabilityName(this.capabilities, id)}</voltgate-badge>`,
        )}
      </div>
      ${this.renderMainValue(device)}
    </li>`;
  }

  private renderMainValue(device: DeviceInfo) {
    const entry = mainEntry(this.cache.forDevice(device.id));
    if (!entry) return html`<p class="hint">${t("shell.devices.noValues")}</p>`;
    return html`<div class="value" data-testid="main-value">
      ${valueTemplate(entry, datapointDef(this.capabilities, entry))} ${qualityBadge(entry.quality)}
    </div>`;
  }

  private find(id: string): DeviceInfo | undefined {
    return this.devices.find((device) => device.id === id);
  }

  private typeName(device: DeviceInfo): string {
    const type = this.types.find(
      (each) => each.addon === device.addon && each.type === device.type,
    );
    return type ? t(type.name) : device.type;
  }

  /** Auswahl für `deviceRef` in Gerätekonfigurationen */
  private deviceOptions(): DeviceOption[] {
    return this.devices.map((device) => ({
      value: device.id,
      label: device.name,
      provides: device.provides,
    }));
  }

  private saved(device: DeviceInfo): void {
    this.view = { kind: "detail", id: device.id };
    this.changed();
  }

  /** Neu laden und die Shell informieren (es gibt kein WS-Thema für Geräte) */
  private readonly changed = () => {
    void this.load();
    this.dispatchEvent(new Event("voltgate-devices-changed", { bubbles: true, composed: true }));
  };

  private back(view: View): void {
    this.view = view.kind === "edit" ? { kind: "detail", id: view.id } : { kind: "list" };
  }

  /** Neue Werte übernehmen; ändert sich die Qualität, kann sich auch der Gerätezustand ändern */
  private applyValues(list: DatapointList): void {
    if (this.cache.apply(list.datapoints)) void this.loadDevices();
    this.requestUpdate();
  }

  /** Dialog vorausgefüllt öffnen; nach Installation bzw. Aktivierung erst Typen und Angebote laden */
  private async addFromInbox({ entry, reload }: InboxAdd): Promise<void> {
    if (reload) await this.load();
    this.view = { kind: "add", preset: entry };
  }

  /** Geräte und Typen; die Angebote getrennt, damit ein langsamer Katalog die Liste nicht aufhält */
  private async load(): Promise<void> {
    await Promise.all([this.loadDevices(), this.loadOffers()]);
  }

  /** Fehlergrenze: Geräte, Typen und Capabilities laden */
  private async loadDevices(): Promise<void> {
    try {
      const [devices, types, capabilities] = await Promise.all([
        api<DeviceList>("/api/v1/devices"),
        api<DeviceTypeList>("/api/v1/device-types"),
        api<CapabilityList>("/api/v1/capabilities"),
      ]);
      this.devices = devices.devices;
      this.types = types.types;
      this.capabilities = capabilities.capabilities;
      this.error = "";
    } catch (err) {
      this.error = errorText(err);
    }
  }

  /** Fehlergrenze: Gerätetypen aus dem Marketplace (ein Fehler ist nur ein Hinweis) */
  private async loadOffers(): Promise<void> {
    try {
      const list = await api<MarketplaceDeviceTypeList>("/api/v1/marketplace/device-types");
      this.offers = list.types;
      this.offerErrors = list.errors;
      this.offersError = "";
    } catch (err) {
      this.offers = [];
      this.offerErrors = [];
      this.offersError = errorText(err);
    }
  }
}

customElements.define("voltgate-devices-page", DevicesPage);
