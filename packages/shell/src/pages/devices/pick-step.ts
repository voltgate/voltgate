// Schritt 1 von „Gerät hinzufügen“: „Gefunden im Netzwerk“ (Discovery, live über WS `discovery`, mit
// Suchen, Ignorieren und Vorschlägen „Addon installieren/aktivieren“), „Hersteller“ (installierte
// Addons mit Gerätetypen, bei mehreren Typen eine Auswahl) und „Im Marketplace“. Meldet die Wahl als
// `voltgate-pick` (`PickDetail`); `reload`: Typen vorher neu laden (Addon gerade installiert).
import type {
  AddonInfo,
  DeviceTypeInfo,
  DiscoveryEntry,
  DiscoveryList,
  DiscoverySuggestion,
  MarketplaceCatalogError,
  MarketplaceDeviceType,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText, guarded, guardedOnce } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { technicalDetails, technicalDetailsStyles } from "../../technical-details.js";
import { subscribe } from "../../ws.js";
import "../../confirm-dialog.js";
import "./device-offer.js";
import { offerAddonName, suggestionAddonName } from "../addons/marketplace-entry.js";
import { enableAddon, installFromCatalog } from "../addons/marketplace-install.js";
import { makersOf, type Maker } from "./add-model.js";

export interface PickDetail {
  addon: string;
  type: string;
  entry?: DiscoveryEntry;
  reload?: boolean;
}

export class PickStep extends LitElement {
  static override properties = {
    types: { attribute: false },
    addons: { attribute: false },
    offers: { attribute: false },
    offerErrors: { attribute: false },
    offersError: { attribute: false },
    list: { state: true },
    open: { state: true },
    busy: { state: true },
    scanRequested: { state: true },
    error: { state: true },
    notice: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    technicalDetailsStyles,
    css`
      section + section {
        margin-top: var(--voltgate-space-4);
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--voltgate-space-2);
      }
      h3 {
        margin: 0 0 var(--voltgate-space-2);
        font-size: var(--voltgate-font-size-control);
      }
      button.li {
        width: 100%;
        border-right: 0;
        border-bottom: 0;
        border-left: 0;
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      button.li:focus-visible {
        outline: 3px solid var(--voltgate-color-focus-ring);
      }
      .types {
        /* Icon-Fläche (32 px) und Abstand der Zeile */
        padding-left: calc(32px + var(--voltgate-space-3));
      }
      .found {
        color: var(--voltgate-color-primary);
      }
      .offer-error {
        margin-bottom: var(--voltgate-space-3);
      }
      .offer-error p.hint {
        margin-bottom: 0;
      }
      .offers {
        display: grid;
        gap: var(--voltgate-space-2);
      }
    `,
  ];
  declare types: DeviceTypeInfo[];
  declare addons: AddonInfo[];
  declare offers: MarketplaceDeviceType[];
  declare offerErrors: MarketplaceCatalogError[];
  declare offersError: string;
  declare list: DiscoveryList | undefined;
  /** Aufgeklappter Hersteller (mehrere Typen) */
  declare open: string;
  declare busy: boolean;
  /** „Suchen“ angefordert, Antwort steht noch aus */
  declare scanRequested: boolean;
  declare error: string;
  declare notice: string;
  private unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { types: [], addons: [], offers: [], offerErrors: [], offersError: "" });
    Object.assign(this, { list: undefined, open: "", busy: false, error: "", notice: "" });
    this.scanRequested = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.unsubscribe = subscribe("discovery", (payload) => (this.list = payload as DiscoveryList));
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubscribe?.();
  }

  override render() {
    return html`${this.renderFound()} ${this.renderMakers()} ${this.renderMarketplace()}
      ${
        this.notice
          ? html`<p class="hint" role="status" data-testid="notice">${this.notice}</p>`
          : nothing
      }
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>`;
  }

  private renderFound() {
    const entries = this.list?.entries ?? [];
    const suggestions = this.list?.suggestions ?? [];
    const count = entries.length + suggestions.length;
    return html`<section data-testid="found">
      <div class="head">
        <h3>${t("shell.discovery.title", { count })}</h3>
        <voltgate-button
          size="sm"
          icon="refresh"
          ?disabled=${this.busy}
          ?busy=${this.scanning()}
          @click=${this.scan}
          >${t("shell.discovery.scan")}</voltgate-button
        >
      </div>
      ${count > 0 ? this.renderFoundList(entries, suggestions) : this.renderFoundEmpty()}
    </section>`;
  }

  private renderFoundList(entries: DiscoveryEntry[], suggestions: DiscoverySuggestion[]) {
    return html`<div class="list">
      ${entries.map((entry) => this.renderEntry(entry))}
      ${suggestions.map((suggestion) => this.renderSuggestion(suggestion))}
    </div>`;
  }

  private renderFoundEmpty() {
    return html`<p class="hint">
      ${t(this.scanning() ? "shell.discovery.scanning" : "shell.discovery.empty")}
    </p>`;
  }

  /** Eigene Anforderung oder eine Suche des Core (z. B. nach Installation eines Addons) */
  private scanning(): boolean {
    return this.scanRequested || this.list?.scanning === true;
  }

  /** Name, „Host · Addon“ und die Details des Fundes (z. B. Modell und Firmware) */
  private renderEntry(entry: DiscoveryEntry) {
    const addon = this.addonName(entry.addon);
    const details = Object.values(entry.details).join(" · ");
    return html`<div class="li" data-entry=${entry.id}>
      <voltgate-icon name="wifi" size="18" class="found"></voltgate-icon>
      <div class="t">
        <b>${entry.name}</b>
        <small>${t("shell.devices.add.foundAt", { host: entry.host, addon })}</small>
        ${details ? html`<small>${details}</small>` : nothing}
      </div>
      <voltgate-button size="sm" variant="primary" @click=${() => this.pick({ ...entry, entry })}
        >${t("shell.discovery.add")}</voltgate-button
      >
      ${this.ignoreButton(entry.id)}
    </div>`;
  }

  /** Angezeigt wird die erste Adresse des Dienstes, sonst der mDNS-Hostname */
  private renderSuggestion(suggestion: DiscoverySuggestion) {
    const { service, action } = suggestion;
    return html`<div class="li" data-suggestion=${suggestion.id}>
      <voltgate-icon name="wifi" size="18"></voltgate-icon>
      <div class="t">
        <b>${service.name}</b>
        <small>${service.addresses[0] ?? service.host} · ${needsText(suggestion)}</small>
      </div>
      <voltgate-button
        size="sm"
        variant="primary"
        ?disabled=${this.busy}
        @click=${() => void this.activate(suggestion)}
        >${t(`shell.discovery.suggestion.${action}`)}</voltgate-button
      >
      ${this.ignoreButton(suggestion.id)}
    </div>`;
  }

  private ignoreButton(id: string) {
    return html`<voltgate-button size="sm" variant="link" @click=${() => void this.ignore(id)}
      >${t("shell.discovery.ignore")}</voltgate-button
    >`;
  }

  private renderMakers() {
    const makers = makersOf(
      this.types,
      (addon) => this.addonName(addon),
      (key) => t(key),
    );
    return html`<section data-testid="makers">
      <h3>${t("shell.devices.add.makers")}</h3>
      ${
        makers.length
          ? html`<div class="list">${makers.map((maker) => this.renderMaker(maker))}</div>`
          : html`<p class="hint">${t("shell.devices.add.noMakers")}</p>`
      }
    </section>`;
  }

  private renderMaker(maker: Maker) {
    const open = this.open === maker.addon;
    const several = maker.types.length > 1;
    return html`<button
        type="button"
        class="li"
        data-maker=${maker.addon}
        aria-expanded=${several ? String(open) : nothing}
        @click=${() => this.chooseMaker(maker)}
      >
        <span class="di"><voltgate-icon name=${maker.icon} size="17"></voltgate-icon></span>
        <span class="t"><b>${maker.name}</b><small>${maker.summary}</small></span>
        <voltgate-icon name=${open ? "chev-d" : "chev-r"} size="16"></voltgate-icon>
      </button>
      ${open ? this.renderTypes(maker) : nothing}`;
  }

  private renderTypes(maker: Maker) {
    return html`<div class="list types" role="group" aria-label=${maker.name}>
      ${maker.types.map((type) => this.renderType(type))}
    </div>`;
  }

  private renderType(type: DeviceTypeInfo) {
    const recommended = type.recommended ? ` · ${t("shell.devices.recommended")}` : "";
    return html`<button
      type="button"
      class="li"
      data-type=${type.type}
      @click=${() => this.pick(type)}
    >
      <span class="t">
        <b>${t(type.name)}${recommended}</b>
        ${type.description ? html`<small>${t(type.description)}</small>` : nothing}
      </span>
      <voltgate-icon name="chev-r" size="16"></voltgate-icon>
    </button>`;
  }

  private renderMarketplace() {
    return html`<section data-testid="marketplace">
      <h3>${t("shell.devices.groupMarketplace")}</h3>
      ${this.renderOfferErrors()}
      ${
        this.offers.length
          ? html`<div class="offers">
              ${this.offers.map(
                (offer) =>
                  html`<voltgate-device-offer
                    .offer=${offer}
                    ?busy=${this.busy}
                    @install=${() => void this.install(offer)}
                  ></voltgate-device-offer>`,
              )}
            </div>`
          : html`<p class="hint">${t("shell.devices.add.noOffers")}</p>`
      }
    </section>`;
  }

  /** Nicht erreichbare Kataloge bzw. Fehler beim Laden: Hinweis, darunter der Fehlertext */
  private renderOfferErrors() {
    const failed = this.offersError
      ? html`<p class="hint" role="note">
          ${t("shell.devices.offer.failed", { error: this.offersError })}
        </p>`
      : nothing;
    return html`${failed}
    ${this.offerErrors.map(
      (error) =>
        html`<div class="offer-error" role="note" data-testid="offer-error">
          <p class="hint">
            ${t("shell.devices.offer.unreachable", { catalog: error.catalog })}<br /><small
              >${errorText(error.error)}</small
            >
          </p>
          ${technicalDetails(error.error)}
        </div>`,
    )}`;
  }

  private addonName(id: string): string {
    const addon = this.addons.find((each) => each.id === id);
    return addon ? t(addon.name) : id;
  }

  /** Ein Typ: gleich weiter; mehrere: Auswahl auf- bzw. zuklappen */
  private chooseMaker(maker: Maker): void {
    const [only] = maker.types;
    if (maker.types.length === 1 && only) this.pick(only);
    else this.open = this.open === maker.addon ? "" : maker.addon;
  }

  private pick(
    choice: { addon: string; type: string; entry?: DiscoveryEntry },
    reload = false,
  ): void {
    const detail: PickDetail = {
      addon: choice.addon,
      type: choice.type,
      entry: choice.entry,
      reload,
    };
    this.dispatchEvent(new CustomEvent("voltgate-pick", { detail, bubbles: true, composed: true }));
  }

  private async scan(): Promise<void> {
    if (this.busy) return;
    this.scanRequested = true;
    await guardedOnce(this, async () => {
      this.notice = "";
      this.list = await api<DiscoveryList>("/api/v1/discovery/scan", { method: "POST" });
    });
    this.scanRequested = false;
  }

  /** Ohne Sperre: Eine Suche kann über 30 s dauern, so lange bleibt „Ignorieren“ bedienbar */
  private ignore(id: string): Promise<void> {
    return guarded(this, async () => {
      this.notice = "";
      const url = `/api/v1/discovery/${encodeURIComponent(id)}/ignore`;
      this.list = await api<DiscoveryList>(url, { method: "POST" });
    });
  }

  /** Addon nach Plan installieren, danach geht es mit seinem Typ weiter */
  private install(offer: MarketplaceDeviceType): Promise<void> {
    return guardedOnce(this, async () => {
      this.notice = "";
      const request = { id: offer.addon, channel: offer.channel, name: offerAddonName(offer) };
      if (await installFromCatalog(this.dialog(), request)) this.pick(offer, true);
    });
  }

  /** Addon installieren bzw. aktivieren, neu suchen, erkannten Eintrag übernehmen */
  private activate(suggestion: DiscoverySuggestion): Promise<void> {
    return guardedOnce(this, async () => {
      this.notice = "";
      if (!(await this.enableSource(suggestion))) return;
      this.list = await api<DiscoveryList>("/api/v1/discovery/scan", { method: "POST" });
      const entry = this.list.entries.find((each) => recognizes(each, suggestion));
      if (entry) this.pick({ ...entry, entry }, true);
      else
        this.notice = t("shell.discovery.notRecognized", { name: suggestionAddonName(suggestion) });
    });
  }

  /** `false`, wenn der Nutzer abbricht */
  private async enableSource(suggestion: DiscoverySuggestion): Promise<boolean> {
    const dialog = this.dialog();
    if (suggestion.action === "enable")
      return (await enableAddon(dialog, suggestion.addon)) !== null;
    const name = suggestionAddonName(suggestion);
    return installFromCatalog(dialog, { id: suggestion.addon, channel: "stable", name });
  }

  private dialog(): ConfirmDialog {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog;
  }
}

/** „braucht Addon „X“ · Marketplace · Offiziell“ bzw. „… · installiert, inaktiv“ */
function needsText(suggestion: DiscoverySuggestion): string {
  const needs = t("shell.discovery.suggestion.needs", { name: suggestionAddonName(suggestion) });
  if (suggestion.action === "enable")
    return `${needs} · ${t("shell.discovery.suggestion.inactive")}`;
  const tier = t(`core.addon.tier.${suggestion.tier}`);
  return `${needs} · ${t("shell.discovery.suggestion.marketplace")} · ${tier}`;
}

/** Eintrag desselben Addons aus demselben mDNS-Dienst */
function recognizes(entry: DiscoveryEntry, suggestion: DiscoverySuggestion): boolean {
  const { service } = suggestion;
  return (
    entry.addon === suggestion.addon &&
    entry.service?.type === service.type &&
    entry.service.name === service.name
  );
}

customElements.define("voltgate-add-pick", PickStep);
