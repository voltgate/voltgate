// Detailansicht eines Geräts: alle Datenpunkte mit Qualität, Befehle, Slot `device.detail` für
// View-Addons, Aktivieren, Bearbeiten, Löschen
import type { CapabilityDef, DatapointEntry, DeviceInfo } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import "../../slot-host.js";
import "./device-command.js";
import { qualityBadge, STATE_VARIANT, valueTemplate } from "./device-view.js";

export class DeviceDetailElement extends LitElement {
  static override properties = {
    device: { attribute: false },
    typeName: { type: String },
    entries: { attribute: false },
    capabilities: { attribute: false },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .head,
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
      }
      h3 {
        font-size: var(--voltgate-font-size-md);
        margin: var(--voltgate-space-4) 0 var(--voltgate-space-2);
      }
      dl {
        display: grid;
        grid-template-columns: minmax(8rem, max-content) 1fr;
        gap: var(--voltgate-space-2) var(--voltgate-space-4);
        margin: 0;
      }
      dt {
        color: var(--voltgate-color-muted);
      }
      dd {
        margin: 0;
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-2);
        align-items: center;
      }
      .commands {
        display: grid;
        gap: var(--voltgate-space-3);
        margin-top: var(--voltgate-space-3);
      }
    `,
  ];
  declare device: DeviceInfo;
  declare typeName: string;
  declare entries: DatapointEntry[];
  declare capabilities: CapabilityDef[];
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.entries = [];
    this.capabilities = [];
    this.typeName = "";
    this.error = "";
  }

  override render() {
    return html`<voltgate-card heading=${this.device.name}>
        <div class="stack">
          ${this.renderHead()} ${this.device.provides.map((id) => this.renderCapability(id))}
          <voltgate-slot name="device.detail" .props=${{ device: this.device }}></voltgate-slot>
          ${this.renderActions()}
          ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        </div>
      </voltgate-card>
      <voltgate-confirm-dialog></voltgate-confirm-dialog>`;
  }

  private renderHead() {
    const { state, message } = this.device.status;
    return html`<div class="head">
        <span class="hint">${this.typeName}</span>
        <voltgate-badge variant=${STATE_VARIANT[state]} data-testid="state"
          >${t(`core.device.state.${state}`)}</voltgate-badge
        >
      </div>
      ${message ? html`<p class="error" data-testid="status-message">${t(message)}</p>` : nothing}`;
  }

  private renderCapability(id: string) {
    const capability = this.capabilities.find((each) => each.id === id);
    if (!capability) return html`<h3>${id}</h3>`;
    const values = this.valuesOf(id);
    return html`<section data-capability=${id}>
      <h3>${t(capability.name)}</h3>
      <dl>
        ${capability.datapoints.map(
          (def) =>
            html`<dt>${t(def.label)}</dt>
              <dd data-key=${def.key}>${this.renderEntry(id, def.key)}</dd>`,
        )}
      </dl>
      ${this.renderCommands(capability, values)}
    </section>`;
  }

  private renderEntry(capability: string, key: string) {
    const entry = this.entries.find((each) => each.capability === capability && each.key === key);
    if (!entry) return html`<span class="hint">–</span>`;
    const def = this.capabilities
      .find((each) => each.id === capability)
      ?.datapoints.find((each) => each.key === key);
    return html`${valueTemplate(entry, def)} ${qualityBadge(entry.quality)}`;
  }

  private renderCommands(capability: CapabilityDef, values: Record<string, unknown>) {
    const commands = capability.commands ?? [];
    if (commands.length === 0 || !this.device.enabled) return nothing;
    return html`<div class="commands">
      ${commands.map(
        (command) =>
          html`<voltgate-device-command
            device=${this.device.id}
            capability=${capability.id}
            .command=${command}
            .current=${values}
          ></voltgate-device-command>`,
      )}
    </div>`;
  }

  private renderEnabledSwitch() {
    return html`<label class="inline">
      <input
        type="checkbox"
        role="switch"
        data-testid="enabled"
        .checked=${live(this.device.enabled)}
        @change=${this.toggle}
      />
      ${t("shell.devices.enabled")}
    </label>`;
  }

  private renderActions() {
    return html`<div class="actions">
      ${this.renderEnabledSwitch()}
      <voltgate-button @click=${() => this.emit("edit")}
        >${t("shell.devices.edit")}</voltgate-button
      >
      <voltgate-button variant="danger" @click=${this.removeDevice}
        >${t("shell.devices.remove")}</voltgate-button
      >
      <voltgate-button @click=${() => this.emit("close")}>${t("shell.back")}</voltgate-button>
    </div>`;
  }

  private valuesOf(capability: string): Record<string, unknown> {
    const own = this.entries.filter((entry) => entry.capability === capability);
    return Object.fromEntries(own.map((entry) => [entry.key, entry.value]));
  }

  private async toggle(event: Event): Promise<void> {
    const enabled = (event.target as HTMLInputElement).checked;
    await this.run(async () => {
      const body = { enabled };
      await api<DeviceInfo>(`/api/v1/devices/${this.device.id}`, { method: "PUT", body });
      this.emit("changed");
    });
  }

  private async removeDevice(): Promise<void> {
    const confirmed = await this.dialog().ask({
      heading: t("shell.devices.removeTitle", { name: this.device.name }),
      body: html`<p>${t("shell.devices.removeIntro")}</p>`,
      confirm: t("shell.devices.remove"),
      danger: true,
    });
    if (!confirmed) return;
    await this.run(async () => {
      await api(`/api/v1/devices/${this.device.id}`, { method: "DELETE" });
      this.emit("changed");
      this.emit("close");
    });
  }

  private dialog(): ConfirmDialog {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog;
  }

  private emit(name: "edit" | "close" | "changed"): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }

  /** Fehlergrenze der Aktionen: Meldung unter den Schaltflächen */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
      this.requestUpdate();
    }
  }
}

customElements.define("voltgate-device-detail", DeviceDetailElement);
