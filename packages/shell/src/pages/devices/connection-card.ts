// Linke Spalte im Bereich „Technik“ des Gerätedetails (Entwurf F): Karte „Verbindung“ mit Zustand
// („verbunden“) und Status („aktiv“), Addon und Version, Typ, Host (Admin), Kennung (→ ADR-009) mit
// Hinweis „vorläufig“ bzw. Warnung „anderes Gerät“, „Weitere“ Geräte der Verbindung, bei einer
// unvollständig eingeordneten Verbindung „kann noch ein Gerät tragen“ (Admin mit „Gerät anlegen“),
// Slot `device.detail`, „Bearbeiten“ (samt Schalter „Verbindung aktiv“) und unten „Gerät entfernen“.
// Messwerte und Befehle: `datapoints-card.ts`.
import { missingSuggested, openFunctions } from "@voltgate/sdk/internal";
import type {
  AddonList,
  Asset,
  DeviceConfig,
  DeviceInfo,
  DeviceTypeInfo,
  HouseInfo,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { guarded, guardedOnce } from "../../errors.js";
import { navigate } from "../../router.js";
import { DEVICES_PATH, devicePath } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import "../../slot-host.js";
import "./asset-form.js";
import "./connection-form.js";
import { typeFactOf } from "./type-name.js";

const NS = "shell.devices.connection";

export class ConnectionCard extends LitElement {
  static override properties = {
    device: { attribute: false },
    asset: { attribute: false },
    assets: { attribute: false },
    house: { attribute: false },
    types: { attribute: false },
    addon: { state: true },
    host: { state: true },
    dialog: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .row {
        margin-top: var(--voltgate-space-2);
      }
      .state {
        font-weight: 600;
      }
      .state[data-state="ok"] {
        color: var(--voltgate-color-success);
      }
      .state[data-state="error"] {
        color: var(--voltgate-color-danger);
      }
      .state[data-state="offline"] {
        color: var(--voltgate-color-warning);
      }
      .state[data-state="disabled"] {
        color: var(--voltgate-color-muted);
      }
      .open {
        margin-top: var(--voltgate-space-2-5);
      }
      .open voltgate-icon {
        flex: none;
      }
      .open .text {
        display: grid;
        flex: 1;
        gap: var(--voltgate-space-2);
        justify-items: start;
      }
      .foot {
        margin-top: var(--voltgate-space-3);
        padding-top: var(--voltgate-space-3);
        border-top: 1px solid var(--voltgate-color-divider);
      }
    `,
  ];
  declare device: DeviceInfo;
  declare asset: Asset;
  declare assets: Asset[];
  declare house: HouseInfo;
  declare types: DeviceTypeInfo[];
  /** Name und Version des Addons */
  declare addon: { name: string; version: string } | undefined;
  declare host: string;
  /** Offener Dialog: weiteres Gerät bzw. Verbindung bearbeiten */
  declare dialog: "asset" | "edit" | null;
  /** „Gerät entfernen“ läuft */
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { assets: [], types: [], addon: undefined });
    Object.assign(this, { host: "", dialog: null, busy: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.loadMeta();
  }

  private admin(): boolean {
    return store.info?.session.scope === "admin";
  }

  override render() {
    const admin = this.admin();
    return html`<voltgate-card heading=${t(`${NS}.title`)}>
        ${admin && this.type() ? this.renderEditButton() : nothing} ${this.renderFacts()}
        ${this.renderMessage()} ${this.renderIdentityNote()} ${this.renderOpen()}
        <voltgate-slot name="device.detail" .props=${{ device: this.device }}></voltgate-slot>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${admin ? this.renderRemove() : nothing}
      </voltgate-card>
      ${this.renderDialog()}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>`;
  }

  private renderEditButton() {
    return html`<voltgate-button
      slot="actions"
      size="sm"
      icon="edit"
      @click=${() => (this.dialog = "edit")}
      >${t("shell.devices.edit")}</voltgate-button
    >`;
  }

  private renderFacts() {
    const addon = this.addon ? `${t(this.addon.name)} ${this.addon.version}` : this.device.addon;
    const facts: [string, string][] = [
      [t(`${NS}.addon`), addon],
      [t(`${NS}.type`), typeFactOf(this.device, this.types)],
    ];
    if (this.host) facts.push([t(`${NS}.host`), this.host]);
    const identity = this.identityFact();
    if (identity) facts.push([t(`${NS}.identity`), identity]);
    return html`<dl class="dl">
      ${this.renderState()}
      ${facts.map(
        ([label, value]) =>
          html`<dt>${label}</dt>
            <dd>${value}</dd>`,
      )}
      ${this.renderSiblings()}
    </dl>`;
  }

  /** „Verbindung: verbunden“ in der Farbe des Zustands und „Status: aktiv“ */
  private renderState() {
    const { state } = this.device.status;
    const word = state === "disabled" ? `${NS}.disconnected` : `shell.devices.status.${state}`;
    return html`<dt>${t(`${NS}.title`)}</dt>
      <dd class="state" data-state=${state} data-testid="state">${t(word)}</dd>
      <dt>${t(`${NS}.status`)}</dt>
      <dd data-testid="enabled">${t(this.device.enabled ? `${NS}.active` : `${NS}.inactive`)}</dd>`;
  }

  /** „SN-1234“ bzw. „SN-1234 (vorläufig)“; ohne Kennung keine Zeile */
  private identityFact(): string | null {
    const identity = this.device.identity;
    if (!identity) return null;
    if (identity.confirmed) return identity.value;
    return t(`${NS}.identityProvisional`, { identity: identity.value });
  }

  /** Warnung bei einer abweichenden Kennung, sonst für den Admin der Hinweis „vorläufig“ */
  private renderIdentityNote() {
    const identity = this.device.identity;
    if (!identity) return nothing;
    if (identity.mismatch !== null) return this.renderMismatch(identity.value, identity.mismatch);
    if (identity.confirmed || !this.admin() || !this.type()) return nothing;
    return html`<div class="note open" data-testid="identity-provisional">
      <voltgate-icon name="info" size="16"></voltgate-icon>
      <div class="text">
        <span>${t(`${NS}.identityConfirmHint`)}</span>
        <voltgate-button size="sm" icon="link" @click=${() => (this.dialog = "edit")}
          >${t(`${NS}.identityTest`)}</voltgate-button
        >
      </div>
    </div>`;
  }

  private renderMismatch(expected: string, reported: string) {
    return html`<voltgate-banner variant="danger" class="row" data-testid="identity-mismatch">
      <voltgate-icon slot="icon" name="alert" size="18"></voltgate-icon>
      ${t(`${NS}.identityMismatch`, { expected, reported })}
    </voltgate-banner>`;
  }

  /** Meldung zum Zustand, z. B. der Fehler des Geräts */
  private renderMessage() {
    const { message } = this.device.status;
    return message
      ? html`<p class="error row" data-testid="status-message">${t(message)}</p>`
      : nothing;
  }

  /** Zeile „Weitere“: Links auf die anderen Geräte der Verbindung */
  private renderSiblings() {
    const others = this.assets.filter((a) => a.device === this.device.id && a.id !== this.asset.id);
    if (others.length === 0) return nothing;
    return html`<dt>${t(`${NS}.others`)}</dt>
      <dd data-testid="siblings">
        ${others.map((other, i) => html`${i > 0 ? ", " : ""}<a href="#${devicePath(other.id)}">${other.name}</a>`)}
      </dd>`;
  }

  /** Hinweis, wenn an der Verbindung noch ein Gerät Platz hat; für den Admin mit „Gerät anlegen“ */
  private renderOpen() {
    const text = this.openText();
    if (text === null) return nothing;
    return html`<div class="note open" data-testid="open-functions">
      <voltgate-icon name="info" size="16"></voltgate-icon>
      <div class="text">
        <span>${text}</span>
        ${
          this.admin()
            ? html`<voltgate-button
                size="sm"
                variant="primary"
                @click=${() => (this.dialog = "asset")}
                >${t(`${NS}.addOpen`)}</voltgate-button
              >`
            : nothing
        }
      </div>
    </div>`;
  }

  /** Text des Hinweises: mit der nächsten fehlenden Funktion aus `assets`, ohne sie allgemein */
  private openText(): string | null {
    const own = this.assets.filter((each) => each.device === this.device.id);
    const hasGrid = this.assets.some((each) => each.function === "grid");
    if (openFunctions(this.device.provides, own, hasGrid).length === 0) return null;
    const suggested = this.type()?.assets ?? [];
    const [fn] = missingSuggested(suggested, this.device.provides, own, hasGrid);
    return fn ? t(`${NS}.open`, { fn: t(`shell.devices.fn.${fn}`) }) : t(`${NS}.unused`);
  }

  /** „Gerät entfernen“ unten in der Karte */
  private renderRemove() {
    return html`<div class="foot">
      <voltgate-button size="sm" variant="danger" icon="trash" @click=${this.removeAsset}
        >${t(`${NS}.remove`)}</voltgate-button
      >
    </div>`;
  }

  private renderDialog() {
    if (this.dialog === null) return nothing;
    const heading =
      this.dialog === "asset"
        ? t("shell.devices.form.addTitle", { name: this.device.name })
        : t(`${NS}.editTitle`);
    return html`<voltgate-dialog open width="640" heading=${heading} @voltgate-close=${this.close}>
      ${this.dialog === "asset" ? this.renderAssetForm() : this.renderEditor()}
    </voltgate-dialog>`;
  }

  private renderAssetForm() {
    return html`<voltgate-asset-form
      .device=${this.device}
      .suggested=${this.type()?.assets ?? []}
      .assets=${this.assets}
      .rooms=${this.house.rooms}
      .floors=${this.house.floors}
      .circuits=${this.house.circuits}
      @voltgate-assets-created=${this.done}
    ></voltgate-asset-form>`;
  }

  /** Typ der Verbindung; fehlt er (Addon entfernt), gibt es kein Formular */
  private type(): DeviceTypeInfo | undefined {
    const { addon, type } = this.device;
    return this.types.find((each) => each.addon === addon && each.type === type);
  }

  private renderEditor() {
    const type = this.type();
    if (!type) return nothing;
    return html`<voltgate-connection-form
      .type=${type}
      .device=${this.device}
      .assets=${this.assets.filter((each) => each.device === this.device.id)}
      .name=${this.device.name}
      @voltgate-saved=${this.done}
      @voltgate-back=${this.close}
    ></voltgate-connection-form>`;
  }

  private readonly close = () => (this.dialog = null);

  private readonly done = () => {
    this.dialog = null;
    this.changed();
  };

  /** Gerät entfernen; ist es das letzte der Verbindung, geht die Verbindung mit */
  private readonly removeAsset = () =>
    guardedOnce(this, async () => {
      if (!(await this.confirmRemove())) return;
      await api(`/api/v1/assets/${this.asset.id}`, { method: "DELETE" });
      this.changed();
      navigate(DEVICES_PATH);
    });

  private confirmRemove(): Promise<boolean> {
    const last = !this.assets.some((a) => a.device === this.device.id && a.id !== this.asset.id);
    return this.confirm().ask({
      heading: t(`${NS}.removeTitle`, { name: this.asset.name }),
      body: html`<p>${t(`${NS}.removeIntro`)}</p>
        ${last ? html`<p>${t(`${NS}.removeLast`)}</p>` : nothing}`,
      confirm: t(`${NS}.remove`),
      danger: true,
    });
  }

  private confirm(): ConfirmDialog {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog;
  }

  private changed(): void {
    this.dispatchEvent(new Event("voltgate-devices-changed", { bubbles: true, composed: true }));
  }

  /** Name und Version des Addons; Host aus der Config nur für den Admin */
  private loadMeta(): Promise<void> {
    return guarded(this, async () => {
      const addons = await api<AddonList>("/api/v1/addons");
      const addon = addons.addons.find((each) => each.id === this.device.addon);
      this.addon = addon ? { name: addon.name, version: addon.version } : undefined;
      if (!this.admin()) return;
      const config = await api<DeviceConfig>(`/api/v1/devices/${this.device.id}/config`);
      const host = config.values.host;
      this.host = typeof host === "string" ? host : "";
    });
  }
}

customElements.define("voltgate-connection-card", ConnectionCard);
