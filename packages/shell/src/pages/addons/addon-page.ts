// Seite eines Addons (#/addons/<id>): Kopf mit Rückweg, Herkunft und Version; Karten Einstellungen,
// Status (Schalter „Aktiv“), Version (Kanal, Update mit Fortschritt), Berechtigungen und Entfernen
import type { AddonInfo, CatalogChannel } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText } from "../../errors.js";
import { navigate } from "../../router.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { currentTheme } from "../../view-context.js";
import "../../confirm-dialog.js";
import "../../release-notes-dialog.js";
import {
  reloadEvent,
  removeAddon,
  replaceEvent,
  setAddonChannel,
  setAddonEnabled,
  updateAddon,
} from "./addon-actions.js";
import { originOf, updateView, type AddonUpdate } from "./addon-model.js";
import "./addon-settings.js";
import { cardStyles } from "../../card-styles.js";
import { statusLineStyles, updateLine } from "../../status-line.js";
import { channelOptions } from "./marketplace-entry.js";
import { devicesText } from "./installed.js";
import { permissionItems } from "./permissions.js";

export class AddonPage extends LitElement {
  static override properties = {
    addon: { attribute: false },
    deviceCount: { type: Number },
    busy: { state: true },
    progress: { state: true },
    notesOpen: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    statusLineStyles,
    css`
      .cards {
        display: grid;
        grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
        gap: var(--voltgate-layout-gap);
        align-items: start;
      }
      .cards > .stack {
        gap: var(--voltgate-layout-gap);
      }
      @media (max-width: 899px) {
        .cards {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];
  declare addon: AddonInfo;
  declare deviceCount: number;
  declare busy: boolean;
  /** Hier gestartetes Update; „Aktualisiert auf …“ gilt, bis die Seite neu geöffnet wird */
  declare progress: AddonUpdate | null;
  declare notesOpen: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.deviceCount = 0;
    this.busy = false;
    this.progress = null;
    this.notesOpen = false;
    this.error = "";
  }

  override render() {
    const addon = this.addon;
    return html`${this.renderHeader(addon)}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <div class="cards">
        <div class="stack">
          ${addon.hasSettings ? html`<voltgate-addon-settings .addon=${addon}></voltgate-addon-settings>` : nothing}
          ${this.renderStatus(addon)} ${this.renderPermissions(addon)}
        </div>
        <div class="stack">${this.renderVersion(addon)} ${this.renderRemove(addon)}</div>
      </div>
      <voltgate-confirm-dialog></voltgate-confirm-dialog>`;
  }

  private renderHeader(addon: AddonInfo) {
    const { origin, variant } = originOf(addon);
    return html`<voltgate-page-header
      heading=${t(addon.name)}
      subtitle=${t(addon.description)}
      back-href="#/addons"
      back-label=${t("shell.nav.addons")}
      theme=${currentTheme()}
    >
      <span slot="actions" class="row" data-testid="addon-origin">
        <voltgate-badge variant=${variant}>${t(`shell.addons.origin.${origin}`)}</voltgate-badge>
        <span class="muted">${addon.version}</span>
      </span>
    </voltgate-page-header>`;
  }

  private renderStatus(addon: AddonInfo) {
    return html`<voltgate-card heading=${t("shell.addons.status")}>
      <div class="li">
        ${addon.required ? nothing : this.renderSwitch(addon)}
        <div class="t">
          <span class="name"
            >${t(addon.required ? "shell.addons.required" : "shell.addons.enabled")}</span
          >
          <small>${devicesText(this.deviceCount)}</small>
        </div>
        <voltgate-badge data-testid="state"
          >${t(`core.addon.state.${addon.status.state}`)}</voltgate-badge
        >
      </div>
      ${addon.status.error ? html`<p class="error" data-testid="addon-error">${addon.status.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderSwitch(addon: AddonInfo) {
    return html`<voltgate-toggle
      data-testid="enabled"
      label=${t("shell.addons.enabled")}
      .checked=${live(addon.enabled)}
      @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) =>
        void this.run(async () => this.toggle(e.detail.checked))}
    ></voltgate-toggle>`;
  }

  private renderVersion(addon: AddonInfo) {
    const { offered, note } = updateView(addon, this.progress);
    return html`<voltgate-card heading=${t("shell.addons.versionTitle")}>
      <dl class="dl">
        <dt>${t("shell.addons.installedVersion")}</dt>
        <dd data-testid="version">${addon.version}</dd>
        ${
          offered
            ? html`<dt>${t("shell.addons.available")}</dt>
                <dd><strong>${offered}</strong> ${this.renderNotesLink(addon)}</dd>`
            : nothing
        }
      </dl>
      ${addon.source === "catalog" ? this.renderChannel(addon) : nothing}
      ${note ? this.renderProgress(note) : nothing}
      ${offered ? this.renderUpdate(offered) : nothing}
    </voltgate-card>`;
  }

  /** „Update auf … wird installiert …“ mit drehendem Icon, danach „Aktualisiert auf …“ */
  private renderProgress({ version, done }: AddonUpdate) {
    const text = t(`shell.addons.updateState.${done ? "done" : "installing"}`, { version });
    return updateLine(text, done, "addon-update-state");
  }

  /** „· Release-Hinweise“ wie bei der Karte „Update“ der Einstellungen, mit Dialog */
  private renderNotesLink(addon: AddonInfo) {
    if (!addon.updateNotes) return nothing;
    const heading = t("shell.addons.notesOf", { name: t(addon.name), version: addon.update ?? "" });
    return html`·
      <voltgate-button variant="link" size="sm" @click=${() => (this.notesOpen = true)}
        >${t("shell.addons.notes")}</voltgate-button
      >
      <voltgate-release-notes-dialog
        ?open=${this.notesOpen}
        heading=${heading}
        .notes=${addon.updateNotes}
        @voltgate-close=${() => (this.notesOpen = false)}
      ></voltgate-release-notes-dialog>`;
  }

  private renderChannel(addon: AddonInfo) {
    return html`<p class="hint">${t("shell.addons.channel")}</p>
      <voltgate-mode-switch
        size="sm"
        label=${t("shell.addons.channel")}
        .options=${channelOptions()}
        .value=${addon.channel ?? "stable"}
        @voltgate-change=${(e: CustomEvent<{ value: CatalogChannel }>) =>
          void this.run(async () => this.setChannel(e.detail.value))}
      ></voltgate-mode-switch>`;
  }

  private renderUpdate(version: string) {
    return html`<p>
      <voltgate-button
        variant="primary"
        size="sm"
        ?disabled=${this.busy}
        @click=${() => void this.run(async () => this.runUpdate(version))}
        >${t("shell.addons.update", { version })}</voltgate-button
      >
    </p>`;
  }

  private renderPermissions(addon: AddonInfo) {
    const items = permissionItems(addon);
    return html`<voltgate-card heading=${t("shell.addons.permissions")}>
      ${items.length === 0 ? html`<p class="hint">${t("shell.addons.noPermissions")}</p>` : nothing}
      <div class="list" data-testid="permissions">
        ${items.map((item) => html`<div class="li"><voltgate-icon name=${item.icon} size="17"></voltgate-icon><span class="t">${item.text}</span></div>`)}
      </div>
    </voltgate-card>`;
  }

  private renderRemove(addon: AddonInfo) {
    if (addon.required) return nothing;
    return html`<voltgate-card heading=${t("shell.addons.removeCard")}>
      <p class="hint">${t("shell.addons.removeIntro")}</p>
      <voltgate-button
        variant="danger"
        icon="trash"
        ?disabled=${this.busy}
        @click=${() => void this.run(async () => this.runRemove())}
        >${t("shell.addons.remove")}</voltgate-button
      >
    </voltgate-card>`;
  }

  private async toggle(enabled: boolean): Promise<void> {
    const updated = await setAddonEnabled(this.dialog(), this.addon, enabled);
    if (updated) this.dispatchEvent(replaceEvent(updated));
    else this.requestUpdate();
  }

  private async setChannel(channel: CatalogChannel): Promise<void> {
    this.dispatchEvent(replaceEvent(await setAddonChannel(this.addon, channel)));
  }

  private async runUpdate(version: string): Promise<void> {
    const addon = this.addon;
    const onRunning = (running: boolean) =>
      (this.progress = running ? { id: addon.id, version, done: false } : null);
    try {
      const installed = await updateAddon(this.dialog(), addon, onRunning);
      if (installed === null) return;
      this.progress = { id: addon.id, version: installed, done: true };
    } catch (err) {
      this.progress = null;
      throw err;
    }
    this.dispatchEvent(reloadEvent());
  }

  private async runRemove(): Promise<void> {
    if (!(await removeAddon(this.dialog(), this.addon))) return;
    this.dispatchEvent(reloadEvent());
    navigate("/addons");
  }

  private dialog(): ConfirmDialog {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog;
  }

  /** Fehlergrenze der Aktionen: Meldung unter dem Kopf; der Stand kommt danach neu vom Core */
  private async run(action: () => Promise<void>): Promise<void> {
    this.busy = true;
    try {
      this.error = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
      this.dispatchEvent(reloadEvent());
    } finally {
      this.busy = false;
    }
  }
}

customElements.define("voltgate-addon-page", AddonPage);
