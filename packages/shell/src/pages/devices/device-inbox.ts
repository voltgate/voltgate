// „Gefunden im Netzwerk“: Inbox der Discovery (live über WS `discovery`) mit Suchen,
// Hinzufügen (öffnet den Dialog mit vorausgefüllter Config) und Ignorieren. Vorschläge für Geräte,
// deren Addon fehlt oder inaktiv ist: „Addon installieren“ bzw. „Addon aktivieren“, danach neu
// suchen und den erkannten Eintrag wie „Hinzufügen“ öffnen.
import type {
  DeviceTypeInfo,
  DiscoveryEntry,
  DiscoveryList,
  DiscoverySuggestion,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { subscribe } from "../../ws.js";
import "../../confirm-dialog.js";
import { suggestionAddonName } from "../addons/marketplace-entry.js";
import { enableAddon, installFromCatalog } from "../addons/marketplace-install.js";

/** Detail des Ereignisses `add`; `reload`: Typen vorher neu laden (Addon gerade installiert) */
export interface InboxAdd {
  entry: DiscoveryEntry;
  reload?: boolean;
}

export class DeviceInbox extends LitElement {
  static override properties = {
    types: { attribute: false },
    list: { state: true },
    busy: { state: true },
    error: { state: true },
    notice: { state: true },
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
      .needs {
        flex-basis: 100%;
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
  declare notice: string;
  private unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    this.types = [];
    this.list = undefined;
    this.busy = false;
    this.error = "";
    this.notice = "";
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
    const suggestions = this.list?.suggestions ?? [];
    const count = entries.length + suggestions.length;
    return html`<voltgate-card heading=${t("shell.discovery.title", { count })}>
      ${
        count > 0
          ? html`<ul data-testid="inbox">
              ${entries.map((entry) => this.renderEntry(entry))}
              ${suggestions.map((suggestion) => this.renderSuggestion(suggestion))}
            </ul>`
          : this.renderEmpty()
      }
      <voltgate-button ?disabled=${this.scanning()} @click=${this.scan}
        >${t("shell.discovery.scan")}</voltgate-button
      >
      ${this.renderMessages()}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </voltgate-card>`;
  }

  private renderMessages() {
    return html`${
      this.notice
        ? html`<p class="hint" role="status" data-testid="notice">${this.notice}</p>`
        : nothing
    }
    ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
  }

  private scanning(): boolean {
    return this.busy || this.list?.scanning === true;
  }

  private renderEmpty() {
    return html`<p class="hint">
      ${t(this.scanning() ? "shell.discovery.scanning" : "shell.discovery.empty")}
    </p>`;
  }

  private renderEntry(entry: DiscoveryEntry) {
    const details = Object.values(entry.details).join(" · ");
    return html`<li data-entry=${entry.id}>
      <span class="name">${entry.name}</span>
      <span class="hint">${entry.host}</span>
      <voltgate-badge>${this.typeName(entry)}</voltgate-badge>
      ${details ? html`<span class="hint">${details}</span>` : nothing}
      <span class="actions">
        <voltgate-button variant="primary" @click=${() => this.add({ entry })}
          >${t("shell.discovery.add")}</voltgate-button
        >
        ${this.ignoreButton(entry.id)}
      </span>
    </li>`;
  }

  /** Angezeigt wird die erste Adresse des Dienstes, sonst der mDNS-Hostname */
  private renderSuggestion(suggestion: DiscoverySuggestion) {
    const { service, action } = suggestion;
    return html`<li data-suggestion=${suggestion.id}>
      <span class="name">${service.name}</span>
      <span class="hint">${service.addresses[0] ?? service.host}</span>
      <span class="hint needs">${needsText(suggestion)}</span>
      <span class="actions">
        <voltgate-button
          variant="primary"
          ?disabled=${this.busy}
          @click=${() => void this.activate(suggestion)}
          >${t(`shell.discovery.suggestion.${action}`)}</voltgate-button
        >
        ${this.ignoreButton(suggestion.id)}
      </span>
    </li>`;
  }

  private ignoreButton(id: string) {
    return html`<voltgate-button @click=${() => void this.ignore(id)}
      >${t("shell.discovery.ignore")}</voltgate-button
    >`;
  }

  private typeName(entry: DiscoveryEntry): string {
    const type = this.types.find((each) => each.addon === entry.addon && each.type === entry.type);
    return type ? t(type.name) : entry.type;
  }

  private add(detail: InboxAdd): void {
    this.dispatchEvent(new CustomEvent("add", { detail, bubbles: true, composed: true }));
  }

  private scan(): Promise<void> {
    return this.run(async () => {
      this.list = await api<DiscoveryList>("/api/v1/discovery/scan", { method: "POST" });
    });
  }

  private ignore(id: string): Promise<void> {
    return this.run(async () => {
      const url = `/api/v1/discovery/${encodeURIComponent(id)}/ignore`;
      this.list = await api<DiscoveryList>(url, { method: "POST" });
    });
  }

  /** Addon installieren bzw. aktivieren, neu suchen, erkannten Eintrag öffnen */
  private activate(suggestion: DiscoverySuggestion): Promise<void> {
    return this.run(async () => {
      if (!(await this.enableSource(suggestion))) return;
      this.list = await api<DiscoveryList>("/api/v1/discovery/scan", { method: "POST" });
      const entry = this.list.entries.find((each) => recognizes(each, suggestion));
      if (entry) this.add({ entry, reload: true });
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

  /** Fehlergrenze der Aktionen */
  private async run(action: () => Promise<void>): Promise<void> {
    this.busy = true;
    try {
      this.error = "";
      this.notice = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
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

customElements.define("voltgate-device-inbox", DeviceInbox);
