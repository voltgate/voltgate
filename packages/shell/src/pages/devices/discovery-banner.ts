// Banner der Discovery über der Geräteliste (nur Admin, live über WS `discovery`):
// „N neue Geräte im Netzwerk: Name (Host), …“ mit „Ignorieren“ (alle gezeigten) und „Hinzufügen“
import type { DiscoveryList } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guardedOnce } from "../../errors.js";
import { NEW_DEVICE_PATH } from "../../routes.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { subscribe } from "../../ws.js";

export class DiscoveryBanner extends LitElement {
  static override properties = {
    list: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = pageStyles;
  declare list: DiscoveryList | undefined;
  declare busy: boolean;
  declare error: string;
  private unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { list: undefined, busy: false, error: "" });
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
    const entries = this.list?.entries ?? [];
    if (entries.length === 0) return nothing;
    const names = entries.map((entry) => `${entry.name} (${entry.host})`).join(", ");
    const lead =
      entries.length === 1
        ? t("shell.devices.banner.one")
        : t("shell.devices.banner.many", { count: entries.length });
    return html`<voltgate-banner variant="info" data-testid="discovery-banner">
        <voltgate-icon slot="icon" name="wifi" size="18"></voltgate-icon>
        <span><b>${lead}</b> ${names}</span>
        <span slot="actions">${this.renderActions()}</span>
      </voltgate-banner>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
  }

  private renderActions() {
    return html`<voltgate-button size="sm" variant="secondary" @click=${this.ignoreAll}
        >${t("shell.devices.banner.ignore")}</voltgate-button
      >
      <voltgate-button size="sm" variant="primary" href="#${NEW_DEVICE_PATH}"
        >${t("shell.devices.banner.add")}</voltgate-button
      >`;
  }

  private readonly ignoreAll = () =>
    guardedOnce(this, async () => {
      for (const entry of this.list?.entries ?? []) {
        const url = `/api/v1/discovery/${encodeURIComponent(entry.id)}/ignore`;
        this.list = await api<DiscoveryList>(url, { method: "POST" });
      }
    });
}

customElements.define("voltgate-discovery-banner", DiscoveryBanner);
