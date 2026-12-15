// Addons: Liste mit Stufe, Version und Status (live über WS), Aktivieren, Settings, Löschen, Upload
import type {
  AddonInfo,
  AddonList,
  AddonState,
  AddonStatusList,
  CatalogChannel,
} from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api, ApiError } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { subscribe } from "../../ws.js";
import "../../confirm-dialog.js";
import "./addon-settings.js";
import "./addon-upload.js";
import { channelOptions } from "./marketplace-entry.js";

const STATE_VARIANT: Record<AddonState, BadgeVariant> = {
  disabled: "neutral",
  starting: "info",
  running: "success",
  restarting: "warning",
  failed: "danger",
  stopped: "neutral",
};

export class AddonsSettingsPage extends LitElement {
  static override properties = {
    addons: { state: true },
    editing: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      ul.addons {
        list-style: none;
        padding: 0;
        margin: 0;
        display: grid;
        gap: var(--voltgate-space-4);
      }
      ul.addons > li + li {
        border-top: 1px solid var(--voltgate-color-border);
        padding-top: var(--voltgate-space-4);
      }
      .head,
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
      }
      li p {
        margin: var(--voltgate-space-2) 0;
      }
    `,
  ];
  declare addons: AddonInfo[];
  declare editing: AddonInfo | undefined;
  declare error: string;
  private unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    this.addons = [];
    this.editing = undefined;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    this.unsubscribe = subscribe("addons", (payload) =>
      this.applyStatus(payload as AddonStatusList),
    );
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubscribe?.();
  }

  override render() {
    const editing = this.editing;
    const content = editing
      ? html`<voltgate-addon-settings
          .addon=${editing}
          @close=${() => (this.editing = undefined)}
        ></voltgate-addon-settings>`
      : this.renderOverview();
    return html`<div class="stack">
      ${content} ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </div>`;
  }

  private renderOverview() {
    return html`<voltgate-card heading=${t("shell.addons.title")}>
        ${
          this.addons.length === 0
            ? html`<p class="hint">${t("shell.addons.empty")}</p>`
            : html`<ul class="addons">
                ${this.addons.map((addon) => this.renderAddon(addon))}
              </ul>`
        }
      </voltgate-card>
      <voltgate-addon-upload @installed=${() => void this.load()}></voltgate-addon-upload>`;
  }

  private renderAddon(addon: AddonInfo) {
    return html`<li data-addon=${addon.id}>
      ${this.renderHead(addon)}
      <p class="hint">${t(addon.description)}</p>
      ${
        addon.status.error
          ? html`<p class="error" data-testid="addon-error">${addon.status.error}</p>`
          : nothing
      }
      ${this.renderActions(addon)}
    </li>`;
  }

  private renderHead(addon: AddonInfo) {
    return html`<div class="head">
      <strong>${t(addon.name)}</strong>
      <span class="hint">${addon.version}</span>
      <voltgate-badge variant=${addon.tier === "local" ? "warning" : "info"}
        >${t(`core.addon.tier.${addon.tier}`)}</voltgate-badge
      >
      <voltgate-badge variant=${STATE_VARIANT[addon.status.state]} data-testid="state"
        >${t(`core.addon.state.${addon.status.state}`)}</voltgate-badge
      >
    </div>`;
  }

  private renderSwitch(addon: AddonInfo) {
    return html`<label class="inline">
      <input
        type="checkbox"
        role="switch"
        data-testid="enabled"
        .checked=${live(addon.enabled)}
        @change=${(event: Event) => void this.toggle(addon, event)}
      />
      ${t("shell.addons.enabled")}
    </label>`;
  }

  private renderActions(addon: AddonInfo) {
    return html`<div class="actions">
      ${this.renderSwitch(addon)} ${this.renderCatalogActions(addon)}
      ${
        addon.hasSettings
          ? html`<voltgate-button @click=${() => (this.editing = addon)}
              >${t("shell.addons.settings")}</voltgate-button
            >`
          : nothing
      }
      <voltgate-button variant="danger" @click=${() => void this.removeAddon(addon)}
        >${t("shell.addons.remove")}</voltgate-button
      >
    </div>`;
  }

  /** Update und Kanal nur für Addons aus einem Katalog */
  private renderCatalogActions(addon: AddonInfo) {
    if (addon.source !== "catalog") return nothing;
    const update = addon.update
      ? html`<voltgate-button variant="primary" @click=${() => void this.updateAddon(addon)}
          >${t("shell.addons.update", { version: addon.update })}</voltgate-button
        >`
      : nothing;
    return html`${update}
      <label class="inline"
        >${t("shell.addons.channel")}
        <select name="channel" @change=${(e: Event) => void this.setChannel(addon, e)}>
          ${channelOptions(addon.channel ?? "stable")}
        </select>
      </label>`;
  }

  private async setChannel(addon: AddonInfo, event: Event): Promise<void> {
    const channel = (event.target as HTMLSelectElement).value as CatalogChannel;
    await this.run(async () => {
      const path = `/api/v1/addons/${addon.id}/channel`;
      this.replace(await api<AddonInfo>(path, { method: "PUT", body: { channel } }));
    });
  }

  /** Update im Kanal; verlangt der Core eine Bestätigung, wird nachgefragt */
  private async updateAddon(addon: AddonInfo): Promise<void> {
    await this.run(async () => {
      const path = `/api/v1/addons/${addon.id}/update`;
      try {
        await api(path, { method: "POST", body: {} });
      } catch (err) {
        if (!(err instanceof ApiError && err.code === "confirm-required")) throw err;
        if (!(await this.confirmUpdate(addon))) return;
        await api(path, { method: "POST", body: { confirm: true } });
      }
      await Promise.all([this.load(), store.reloadTexts()]);
    });
  }

  private confirmUpdate(addon: AddonInfo): Promise<boolean> {
    return this.dialog().ask({
      heading: t("shell.addons.updateTitle", { name: t(addon.name) }),
      body: html`<p class="warning">${t("shell.marketplace.thirdParty")}</p>`,
      confirm: t("shell.marketplace.update"),
    });
  }

  private async load(): Promise<void> {
    await this.run(async () => {
      this.addons = (await api<AddonList>("/api/v1/addons")).addons;
    });
  }

  /** Beim Aktivieren mit Berechtigungen erst bestätigen lassen */
  private async toggle(addon: AddonInfo, event: Event): Promise<void> {
    const enabled = (event.target as HTMLInputElement).checked;
    const needsConfirm = enabled && addon.confirmRequired;
    if (needsConfirm && !(await this.confirmPermissions(addon))) {
      this.requestUpdate();
      return;
    }
    await this.run(async () => {
      const body = { enabled, ...(needsConfirm ? { confirm: true } : {}) };
      const path = `/api/v1/addons/${addon.id}/enabled`;
      this.replace(await api<AddonInfo>(path, { method: "PUT", body }));
      // Sprachpakete gelten nur für aktive Addons
      await store.reloadTexts();
    });
  }

  private confirmPermissions(addon: AddonInfo): Promise<boolean> {
    return this.dialog().ask({
      heading: t("shell.addons.confirmTitle", { name: t(addon.name) }),
      body: html`<p>${t("shell.addons.confirmIntro")}</p>
        <ul data-testid="permissions">
          ${permissionTexts(addon).map((text) => html`<li>${text}</li>`)}
        </ul>`,
      confirm: t("shell.addons.enable"),
    });
  }

  private async removeAddon(addon: AddonInfo): Promise<void> {
    const confirmed = await this.dialog().ask({
      heading: t("shell.addons.removeTitle", { name: t(addon.name) }),
      body: html`<p>${t("shell.addons.removeIntro")}</p>`,
      confirm: t("shell.addons.remove"),
      danger: true,
    });
    if (!confirmed) return;
    await this.run(async () => {
      await api(`/api/v1/addons/${addon.id}`, { method: "DELETE" });
      await Promise.all([this.load(), store.reloadTexts()]);
    });
  }

  private dialog(): ConfirmDialog {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog;
  }

  private replace(updated: AddonInfo): void {
    this.addons = this.addons.map((addon) => (addon.id === updated.id ? updated : addon));
  }

  /** Status aus dem WS-Thema `addons` übernehmen */
  private applyStatus(list: AddonStatusList): void {
    const entries = new Map(list.addons.map((entry) => [entry.id, entry]));
    this.addons = this.addons.map((addon) => {
      const entry = entries.get(addon.id);
      return entry ? { ...addon, enabled: entry.enabled, status: entry.status } : addon;
    });
  }

  /** Fehlergrenze der Aktionen: Meldung unter der Liste */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

/** Texte der Berechtigungen, die eine Bestätigung brauchen oder Netzwerk nutzen */
export function permissionTexts(addon: Pick<AddonInfo, "permissions">): string[] {
  const { network, history, upload } = addon.permissions;
  const texts: string[] = [];
  if (network?.length)
    texts.push(t("core.addon.permission.network", { hosts: network.join(", ") }));
  if (history === "write") texts.push(t("core.addon.permission.history"));
  if (upload) texts.push(t("core.addon.permission.upload", { maxMb: upload.maxMb }));
  return texts;
}

customElements.define("voltgate-settings-addons", AddonsSettingsPage);
