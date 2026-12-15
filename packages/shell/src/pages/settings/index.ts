// Einstellungen mit Reitern; ohne Admin-Anmeldung erscheint die Anmeldung
import { css, html, LitElement } from "lit";
import { navigate, RouteController } from "../../router.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "./addons.js";
import "./control.js";
import "./devices.js";
import "./marketplace.js";
import "./security.js";
import "./system.js";

const TABS = [
  {
    id: "security",
    element: () => html`<voltgate-settings-security></voltgate-settings-security>`,
  },
  { id: "devices", element: () => html`<voltgate-settings-devices></voltgate-settings-devices>` },
  { id: "addons", element: () => html`<voltgate-settings-addons></voltgate-settings-addons>` },
  {
    id: "marketplace",
    element: () => html`<voltgate-settings-marketplace></voltgate-settings-marketplace>`,
  },
  { id: "control", element: () => html`<voltgate-settings-control></voltgate-settings-control>` },
  { id: "system", element: () => html`<voltgate-settings-system></voltgate-settings-system>` },
];

export class SettingsPage extends LitElement {
  static override styles = [
    pageStyles,
    css`
      nav {
        display: flex;
        gap: var(--voltgate-space-2);
        overflow-x: auto;
        margin-bottom: var(--voltgate-space-4);
        border-bottom: 1px solid var(--voltgate-color-border);
      }
      nav a {
        padding: var(--voltgate-space-2) var(--voltgate-space-3);
        color: var(--voltgate-color-muted);
        text-decoration: none;
        border-bottom: 2px solid transparent;
        white-space: nowrap;
      }
      nav a[aria-current="page"] {
        color: var(--voltgate-color-text);
        border-bottom-color: var(--voltgate-color-primary);
      }
    `,
  ];
  private readonly route = new RouteController(this);

  constructor() {
    super();
    new StoreController(this);
  }

  override render() {
    if (store.info?.session.scope !== "admin")
      return html`<voltgate-login-page></voltgate-login-page>`;
    const path = this.route.path;
    const tab = TABS.find(
      ({ id }) => path === `/settings/${id}` || path.startsWith(`/settings/${id}/`),
    );
    if (!tab) {
      navigate("/settings/security");
      return html``;
    }
    return html`<h1>${t("shell.settings.title")}</h1>
      <nav aria-label=${t("shell.settings.title")}>
        ${TABS.map((entry) => this.tabLink(entry.id, entry === tab))}
      </nav>
      ${tab.element()}`;
  }

  private tabLink(id: string, active: boolean) {
    return html`<a href="#/settings/${id}" aria-current=${active ? "page" : "false"}
      >${t(`shell.settings.tabs.${id}`)}</a
    >`;
  }
}

customElements.define("voltgate-settings-page", SettingsPage);
