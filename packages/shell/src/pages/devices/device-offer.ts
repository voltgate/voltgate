// Gerätetyp aus dem Marketplace im Dialog „Gerät hinzufügen“: Name und Beschreibung aus dem
// Katalog, Addon mit Version und Stufe, Hinweis „von Dritten“; „Addon installieren“ meldet `install`
import type { MarketplaceDeviceType } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import {
  isThirdParty,
  offerAddonName,
  offerText,
  TIER_VARIANT,
} from "../addons/marketplace-entry.js";

export class DeviceOffer extends LitElement {
  static override properties = { offer: { attribute: false }, busy: { type: Boolean } };
  static override styles = [
    pageStyles,
    css`
      :host {
        display: block;
        border: 1px solid var(--voltgate-color-border);
        border-radius: var(--voltgate-radius-md);
        padding: var(--voltgate-space-3);
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
      }
      p {
        margin: var(--voltgate-space-2) 0;
      }
    `,
  ];
  declare offer: MarketplaceDeviceType;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    this.busy = false;
  }

  override render() {
    const offer = this.offer;
    const description = offerText(offer, "description");
    return html`<div data-testid="offer">
      <strong>${offerText(offer, "name")}</strong>
      ${description ? html`<p class="hint">${description}</p>` : nothing} ${this.renderAddon(offer)}
      ${
        isThirdParty(offer.tier)
          ? html`<p class="warning" data-testid="third-party">
              ${t("shell.marketplace.thirdParty")}
            </p>`
          : nothing
      }
      <voltgate-button variant="primary" ?disabled=${this.busy} @click=${this.install}
        >${t("shell.devices.offer.install")}</voltgate-button
      >
    </div>`;
  }

  private renderAddon(offer: MarketplaceDeviceType) {
    const name = offerAddonName(offer);
    return html`<p class="head">
      <span>${t("shell.devices.offer.addon", { name, version: offer.version })}</span>
      <voltgate-badge variant=${TIER_VARIANT[offer.tier]}
        >${t(`core.addon.tier.${offer.tier}`)}</voltgate-badge
      >
    </p>`;
  }

  private install(): void {
    this.dispatchEvent(new CustomEvent("install", { detail: this.offer }));
  }
}

customElements.define("voltgate-device-offer", DeviceOffer);
