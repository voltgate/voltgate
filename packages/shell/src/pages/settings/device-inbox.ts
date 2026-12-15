// „Gefunden im Netzwerk“: Inbox der Discovery (live über WS `discovery`) mit Suchen,
// Hinzufügen (öffnet den Dialog mit vorausgefüllter Config) und Ignorieren
import type { DeviceTypeInfo, DiscoveryEntry, DiscoveryList } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { subscribe } from "../../ws.js";

export class DeviceInbox extends LitElement {
  static override properties = {
    types: { attribute: false },
    list: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      ul {
        list-style: none;
        padding: 0;
        margin: 0 0 var(--voltgate-space-3);
        display: grid;
        gap: var(--voltgate-space-3);
      }
      li {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
      }
      .name {
        font-weight: 600;
      }
      .actions {
        display: flex;
        gap: var(--voltgate-space-2);
        margin-left: auto;
      }
    `,
  ];
  declare types: DeviceTypeInfo[];
  declare list: DiscoveryList | undefined;
  declare busy: boolean;
  declare error: string;
  private unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    this.types = [];
    this.list = undefined;
    this.busy = false;
    this.error = "";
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
    const scanning = this.busy || this.list?.scanning === true;
    return html`<voltgate-card heading=${t("shell.discovery.title", { count: entries.length })}>
      ${
        entries.length > 0
          ? html`<ul data-testid="inbox">
              ${entries.map((entry) => this.renderEntry(entry))}
            </ul>`
          : html`<p class="hint">
              ${t(scanning ? "shell.discovery.scanning" : "shell.discovery.empty")}
            </p>`
      }
      <voltgate-button ?disabled=${scanning} @click=${this.scan}
        >${t("shell.discovery.scan")}</voltgate-button
      >
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderEntry(entry: DiscoveryEntry) {
    const details = Object.values(entry.details).join(" · ");
    return html`<li data-entry=${entry.id}>
      <span class="name">${entry.name}</span>
      <span class="hint">${entry.host}</span>
      <voltgate-badge>${this.typeName(entry)}</voltgate-badge>
      ${details ? html`<span class="hint">${details}</span>` : nothing}
      <span class="actions">
        <voltgate-button variant="primary" @click=${() => this.add(entry)}
          >${t("shell.discovery.add")}</voltgate-button
        >
        <voltgate-button @click=${() => void this.ignore(entry)}
          >${t("shell.discovery.ignore")}</voltgate-button
        >
      </span>
    </li>`;
  }

  private typeName(entry: DiscoveryEntry): string {
    const type = this.types.find((each) => each.addon === entry.addon && each.type === entry.type);
    return type ? t(type.name) : entry.type;
  }

  private add(entry: DiscoveryEntry): void {
    this.dispatchEvent(new CustomEvent("add", { detail: entry, bubbles: true, composed: true }));
  }

  private scan(): Promise<void> {
    return this.run(async () => {
      this.list = await api<DiscoveryList>("/api/v1/discovery/scan", { method: "POST" });
    });
  }

  private ignore(entry: DiscoveryEntry): Promise<void> {
    return this.run(async () => {
      const url = `/api/v1/discovery/${encodeURIComponent(entry.id)}/ignore`;
      this.list = await api<DiscoveryList>(url, { method: "POST" });
    });
  }

  /** Fehlergrenze der Aktionen */
  private async run(action: () => Promise<void>): Promise<void> {
    this.busy = true;
    try {
      this.error = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }
}

customElements.define("voltgate-device-inbox", DeviceInbox);
