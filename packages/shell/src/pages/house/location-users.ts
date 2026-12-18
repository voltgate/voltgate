// Karte „Wer nutzt den Standort?“: Addons mit `permissions.location`, Angebot „Wetter“ aus den
// Katalogen und Hinweis zur Zeitzone. Ein Fehler beim Katalog blendet nur die Zeile „Wetter“ aus.
import type {
  AddonList,
  DeviceTypeList,
  MarketplaceDeviceType,
  MarketplaceDeviceTypeList,
} from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { addonsTabPath } from "../../routes.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { categoryIcon } from "../addons/addon-model.js";
import { locationUsers, type LocationUser, type LocationUsers } from "./house-model.js";

const NS = "shell.house.location";

export class LocationUsersCard extends LitElement {
  static override properties = { users: { state: true }, error: { state: true } };
  static override styles = [pageStyles, cardStyles];
  declare users: LocationUsers | undefined;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { users: undefined, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, () => this.load());
  }

  override render() {
    return html`<voltgate-card heading=${t(`${NS}.users`)} data-testid="location-users">
      ${this.users ? this.renderRows(this.users) : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <p class="note">
        <voltgate-icon name="info" size="16"></voltgate-icon>
        <span>${t(`${NS}.timezoneNote`)}</span>
      </p>
    </voltgate-card>`;
  }

  private renderRows(users: LocationUsers) {
    if (users.addons.length === 0 && !users.weatherOffer)
      return html`<p class="muted">${t(`${NS}.noUsers`)}</p>`;
    return html`<div class="list">
      ${users.addons.map((addon) => this.renderAddon(addon))}
      ${users.weatherOffer ? this.renderWeather() : nothing}
    </div>`;
  }

  private renderAddon(addon: LocationUser) {
    const state = addon.enabled ? "active" : "inactive";
    return html`<a class="li" href="#/addons/${addon.id}" data-addon=${addon.id}>
      <span class="di"
        ><voltgate-icon name=${categoryIcon(addon.categories)} size="16"></voltgate-icon
      ></span>
      <span class="t"
        ><span class="name">${t(addon.name)}</span
        ><small>${t(`${NS}.usesCoordinates`)}</small></span
      >
      <voltgate-badge variant=${addon.enabled ? "success" : "neutral"}
        >${t(`${NS}.${state}`)}</voltgate-badge
      >
      <voltgate-icon name="chev-r" size="16"></voltgate-icon>
    </a>`;
  }

  private renderWeather() {
    return html`<div class="li" data-testid="weather-offer">
      <span class="di"><voltgate-icon name="cloud" size="16"></voltgate-icon></span>
      <span class="t"
        ><span class="name">${t(`${NS}.weather`)}</span
        ><small>${t(`${NS}.weatherMissing`)}</small></span
      >
      <voltgate-button size="sm" href="#${addonsTabPath("marketplace")}"
        >${t(`${NS}.toMarketplace`)}</voltgate-button
      >
    </div>`;
  }

  private async load(): Promise<void> {
    const [addons, types, offers] = await Promise.all([
      api<AddonList>("/api/v1/addons"),
      api<DeviceTypeList>("/api/v1/device-types"),
      this.loadOffers(),
    ]);
    this.users = locationUsers(addons.addons, types.types, offers);
  }

  /** Angebote der Kataloge; ohne Katalog (Fehler, offline) keine Zeile „Wetter“ */
  private async loadOffers(): Promise<MarketplaceDeviceType[]> {
    try {
      return (await api<MarketplaceDeviceTypeList>("/api/v1/marketplace/device-types")).types;
    } catch {
      return [];
    }
  }
}

customElements.define("voltgate-location-users", LocationUsersCard);
