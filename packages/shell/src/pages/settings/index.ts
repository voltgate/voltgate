// Einstellungen als Kartenseite (`#/settings`): links Regelung und Entscheidungen, rechts Update, Backup,
// Historie, Standort, System und Karten der Addons (Slot `settings.section`); `#/settings/decisions`
// zeigt das ganze Entscheidungs-Log. Ohne Admin-Anmeldung erscheint die Anmeldung.
import { css, html, LitElement } from "lit";
import { RouteController } from "../../router.js";
import { resolveRoute } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme, EnvController } from "../../view-context.js";
import "../../slot-host.js";
import "../login.js";
import "./backup-card.js";
import "./control-card.js";
import "./decision-log.js";
import "./decisions-card.js";
import "./system-card.js";
import "./system-settings-card.js";
import "./update-card.js";

export class SettingsPage extends LitElement {
  static override styles = [
    pageStyles,
    css`
      .cols {
        display: grid;
        grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
        gap: var(--voltgate-layout-gap);
        align-items: start;
      }
      @media (max-width: 899px) {
        .cols {
          grid-template-columns: minmax(0, 1fr);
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
    if (route.kind === "settings" && route.decisions)
      return html`<voltgate-decision-log></voltgate-decision-log>`;
    return html`<voltgate-page-header
        heading=${t("shell.settings.title")}
        subtitle=${t("shell.settings.subtitle")}
        theme=${currentTheme()}
      ></voltgate-page-header>
      <div class="cols">
        <div class="stack">
          <voltgate-control-card></voltgate-control-card>
          <voltgate-decisions-card></voltgate-decisions-card>
        </div>
        <div class="stack">${this.renderSystem()}</div>
      </div>`;
  }

  private renderSystem() {
    return html`<voltgate-update-card></voltgate-update-card>
      <voltgate-backup-card></voltgate-backup-card>
      <voltgate-system-settings-card group="history"></voltgate-system-settings-card>
      <voltgate-system-settings-card group="location"></voltgate-system-settings-card>
      <voltgate-system-card></voltgate-system-card>
      <voltgate-slot name="settings.section"></voltgate-slot>`;
  }
}

customElements.define("voltgate-settings-page", SettingsPage);
