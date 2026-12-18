// Seite „Haus“ (`#/house/<tab>`, nur Admin): Seitenkopf mit Reitern Standort, Etagen & Räume und
// Elektrik (mobil als Chips). „Speichern“ im Kopf gilt dem Standort; Räume werden einzeln übernommen.
import { css, html, LitElement, nothing, type TemplateResult } from "lit";
import { navigate, RouteController } from "../../router.js";
import { HOUSE_TABS, housePath, resolveRoute, type HouseTab } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { cardStyles } from "../../card-styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import "../login.js";
import type { HouseLocation } from "./location.js";
import "./electric.js";
import "./location.js";
import "./rooms.js";

/** Inhalt je Reiter */
const TAB_PAGES: Record<HouseTab, () => TemplateResult> = {
  location: () => html`<voltgate-house-location></voltgate-house-location>`,
  rooms: () => html`<voltgate-house-rooms></voltgate-house-rooms>`,
  electric: () => html`<voltgate-house-electric></voltgate-house-electric>`,
};

export class HousePage extends LitElement {
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .mobile-tabs {
        display: none;
      }
      @media (max-width: 899px) {
        voltgate-tabs {
          display: none;
        }
        .mobile-tabs {
          display: flex;
          margin-bottom: var(--voltgate-space-3);
        }
      }
    `,
  ];
  private readonly route = new RouteController(this);

  constructor() {
    super();
    new StoreController(this);
    new EnvController(this);
  }

  override render() {
    if (store.info?.session.scope !== "admin")
      return html`<voltgate-login-page></voltgate-login-page>`;
    const route = resolveRoute(this.route.path);
    const tab = route.kind === "house" ? route.tab : "location";
    return html`${this.renderHeader(tab)} ${this.renderChips(tab)} ${TAB_PAGES[tab]()}`;
  }

  private renderHeader(tab: HouseTab) {
    return html`<voltgate-page-header
      heading=${t("shell.house.title")}
      subtitle=${t("shell.house.subtitle")}
      theme=${currentTheme()}
    >
      ${tab === "location" ? this.renderSave() : nothing}
      <voltgate-tabs slot="tabs" .tabs=${this.tabLinks(tab)} label=${t("shell.house.title")}>
      </voltgate-tabs>
    </voltgate-page-header>`;
  }

  private renderSave() {
    return html`<voltgate-button
      slot="actions"
      variant="primary"
      @click=${() => void this.location()?.save()}
      >${t("shell.save")}</voltgate-button
    >`;
  }

  private location(): HouseLocation | null {
    return this.renderRoot.querySelector<HouseLocation>("voltgate-house-location");
  }

  private tabLinks(active: HouseTab) {
    return HOUSE_TABS.map((id) => ({
      href: `#${housePath(id)}`,
      label: t(`shell.house.tabs.${id}`),
      active: id === active,
    }));
  }

  /** Mobil: Chips statt Reiter */
  private renderChips(active: HouseTab) {
    return html`<div class="chips mobile-tabs" role="group" aria-label=${t("shell.house.title")}>
      ${HOUSE_TABS.map(
        (id) =>
          html`<voltgate-chip ?selected=${id === active} @click=${() => navigate(housePath(id))}
            >${t(`shell.house.tabs.${id}`)}</voltgate-chip
          >`,
      )}
    </div>`;
  }
}

customElements.define("voltgate-house-page", HousePage);
