// Karte „Im Haus“ im Gerätedetail: Funktion, Raum und Stromkreis, „Schalten erlauben“ (Admin; vor dem
// Abschalten eine Rückfrage), für Admins bei freigebbaren Geräten „Darf schalten“ (`who-card.ts`),
// Hinweis mit Link auf „Haus › Elektrik“ bei Netz und Zähler eines Kreises, „Bearbeiten“ mit Name,
// Symbol, Raum, Funktion und Stromkreis (`PUT /api/v1/assets/:id`).
import {
  allowedFunctions,
  hasSwitchOption,
  usedCapabilities,
  type AssetFn,
} from "@voltgate/sdk/internal";
import {
  VIEW_ICON_NAMES,
  type Asset,
  type AssetUpdateBody,
  type DeviceInfo,
  type HouseInfo,
} from "@voltgate/sdk/schema";
import { grantable } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { guarded, guardedOnce } from "../../errors.js";
import { housePath } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import { subtitleOf } from "./device-model.js";
import "./who-card.js";

/** Symbole zur Auswahl für Geräte */
const ASSET_ICONS = [
  ...["plug", "car", "sun", "battery", "grid", "gauge", "bolt", "flame", "thermo", "snow"],
  ...["washer", "dish", "lamp", "monitor", "fan", "drop", "radiator", "tag"],
].filter((name) => (VIEW_ICON_NAMES as readonly string[]).includes(name));
const IN_CIRCUIT = new Set<AssetFn>(["consumer", "producer", "storage", "measurement"]);

interface Draft {
  name: string;
  icon: string;
  room: string;
  fn: AssetFn;
  circuit: string;
}

export class AssetCard extends LitElement {
  static override properties = {
    asset: { attribute: false },
    assets: { attribute: false },
    device: { attribute: false },
    house: { attribute: false },
    draft: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .who {
        display: block;
        margin-top: var(--voltgate-space-2);
        padding-top: var(--voltgate-space-2-5);
        border-top: 1px solid var(--voltgate-color-divider);
      }
      .switch {
        display: flex;
        gap: var(--voltgate-space-3);
        align-items: flex-start;
        margin-top: var(--voltgate-space-2);
        padding-top: var(--voltgate-space-2-5);
        border-top: 1px solid var(--voltgate-color-divider);
      }
    `,
  ];
  declare asset: Asset;
  declare assets: Asset[];
  declare device: DeviceInfo | undefined;
  declare house: HouseInfo;
  /** Offener Dialog „Bearbeiten“ */
  declare draft: Draft | null;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { assets: [], device: undefined, draft: null, busy: false, error: "" });
  }

  private admin(): boolean {
    return store.info?.session.scope === "admin";
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.devices.house.title")} data-testid="asset">
      ${
        this.admin()
          ? html`<voltgate-button slot="actions" size="sm" icon="edit" @click=${this.edit}
              >${t("shell.devices.asset.edit")}</voltgate-button
            >`
          : nothing
      }
      ${this.renderFacts()} ${this.renderElectricHint()} ${this.renderSwitch()} ${this.renderWho()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.draft ? this.renderEdit(this.draft) : nothing}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </voltgate-card>`;
  }

  private renderFacts() {
    const { asset, house } = this;
    const room = house.rooms.find((each) => each.id === asset.room);
    const circuit = house.circuits.find((each) => each.id === asset.circuit);
    return html`<dl class="dl">
      <dt>${t("shell.devices.asset.fn")}</dt>
      <dd>${t(`shell.devices.fn.${asset.function}`)}</dd>
      <dt>${t("shell.devices.asset.room")}</dt>
      <dd>${room ? subtitleOf(room, house.floors, "", t) : t("shell.devices.asset.noRoom")}</dd>
      ${
        IN_CIRCUIT.has(asset.function)
          ? html`<dt>${t("shell.devices.asset.circuit")}</dt>
              <dd>${circuit?.name ?? t("shell.devices.asset.noCircuit")}</dd>`
          : nothing
      }
    </dl>`;
  }

  /** Netz und Zähler eines Kreises: Grenzen und Zuordnung stehen unter „Haus › Elektrik“ */
  private renderElectricHint() {
    const meterOf = this.house.circuits.find((each) => each.meter === this.asset.id);
    if (this.asset.function !== "grid" && !meterOf) return nothing;
    const text = meterOf
      ? t("shell.devices.asset.meterHint", { name: meterOf.name })
      : t("shell.devices.asset.gridHint");
    return html`<p class="note" data-testid="electric-hint">
      <voltgate-icon name="info" size="16"></voltgate-icon>
      <span
        >${text}
        <a href="#${housePath("electric")}">${t("shell.devices.asset.toElectric")}</a></span
      >
    </p>`;
  }

  private renderSwitch() {
    if (!hasSwitchOption(this.asset.function, this.device?.provides ?? [])) return nothing;
    const admin = this.admin();
    const hint = admin
      ? t("shell.devices.asset.switchableHint")
      : t("shell.devices.asset.adminOnly");
    return html`<div class="switch">
      <voltgate-toggle
        data-testid="switchable"
        .checked=${live(this.asset.switchable)}
        ?disabled=${!admin}
        label=${t("shell.devices.asset.switchable")}
        @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) => void this.setSwitchable(e.detail.checked)}
      ></voltgate-toggle>
      <div>
        <b>${t("shell.devices.asset.switchable")}</b>
        <div class="hint">${hint}</div>
      </div>
    </div>`;
  }

  /** „Darf schalten“ nur für Admins (`/api/v1/users`) bei freigebbaren Geräten */
  private renderWho() {
    if (!this.admin() || !grantable(this.asset.function, this.device?.provides ?? []))
      return nothing;
    return html`<voltgate-who-card class="who" .asset=${this.asset}></voltgate-who-card>`;
  }

  /** Schalter „Schalten erlauben“ zeigen und fokussieren (Hinweise der Strategien und Vorschau) */
  focusSwitchable(): void {
    const toggle = this.renderRoot.querySelector<HTMLElement>('[data-testid="switchable"]');
    toggle?.scrollIntoView({ block: "center", behavior: "smooth" });
    toggle?.shadowRoot?.querySelector<HTMLElement>('[role="switch"]')?.focus();
  }

  /** Aus erst nach Rückfrage; bei Abbruch springt der Schalter zurück */
  private async setSwitchable(switchable: boolean): Promise<void> {
    if (!switchable && !(await this.confirmDisable())) {
      this.requestUpdate();
      return;
    }
    await guarded(this, async () => {
      const path = `/api/v1/assets/${this.asset.id}/switchable`;
      await api(path, { method: "PUT", body: { switchable } });
      this.changed();
    });
  }

  private confirmDisable(): Promise<boolean> {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog.ask({
      heading: t("shell.devices.asset.disableTitle"),
      body: html`<p>${t("shell.devices.asset.disableText")}</p>`,
      confirm: t("shell.devices.asset.disableConfirm"),
      danger: true,
    });
  }

  private readonly edit = () => {
    const { name, icon, room, function: fn, circuit } = this.asset;
    this.draft = { name, icon: icon ?? "", room: room ?? "", fn, circuit: circuit ?? "" };
  };

  private renderEdit(draft: Draft) {
    return html`<voltgate-dialog
      open
      width="560"
      heading=${t("shell.devices.asset.editTitle")}
      @voltgate-close=${() => (this.draft = null)}
    >
      <form id="edit" @submit=${this.save}>
        ${this.renderName(draft)} ${this.renderIcons(draft)} ${this.renderRoomSelect(draft)}
        ${this.renderFunctionSelect(draft)}
        ${IN_CIRCUIT.has(draft.fn) ? this.renderCircuitSelect(draft) : nothing}
      </form>
      <voltgate-button slot="actions" variant="primary" @click=${this.save}
        >${t("shell.devices.control.save")}</voltgate-button
      >
    </voltgate-dialog>`;
  }

  private renderName(draft: Draft) {
    return html`<label
      >${t("shell.devices.form.name")}
      <input
        name="name"
        required
        maxlength="80"
        .value=${draft.name}
        @input=${(e: Event) => this.patch({ name: (e.target as HTMLInputElement).value })}
    /></label>`;
  }

  private renderIcons(draft: Draft) {
    const options = ASSET_ICONS.map((name) => {
      const key = `shell.house.icons.${name}`;
      const label = t(key);
      return { value: name, label: label === key ? name : label };
    });
    return html`<div>
      <span class="muted">${t("shell.devices.asset.icon")}</span>
      <voltgate-icon-picker
        label=${t("shell.devices.asset.icon")}
        .options=${options}
        .value=${draft.icon}
        @voltgate-change=${(e: CustomEvent<{ value: string }>) => this.patch({ icon: e.detail.value })}
      ></voltgate-icon-picker>
    </div>`;
  }

  private renderRoomSelect(draft: Draft) {
    const rooms = this.house.rooms;
    return this.select("room", t("shell.devices.form.room"), draft.room, [
      ["", t("shell.devices.form.noRoom")],
      ...rooms.map((room): [string, string] => [
        room.id,
        subtitleOf(room, this.house.floors, "", t),
      ]),
    ]);
  }

  /** Funktionen, die dieses Gerät an seiner Verbindung haben kann (ohne Dienst) */
  private renderFunctionSelect(draft: Draft) {
    const provides = this.device?.provides ?? [];
    const others = this.assets.filter(
      (a) => a.device === this.asset.device && a.id !== this.asset.id,
    );
    const hasGrid = this.assets.some((a) => a.function === "grid" && a.id !== this.asset.id);
    const allowed = allowedFunctions(provides, usedCapabilities(others, provides), hasGrid);
    const fns = [...allowed].filter((fn) => fn !== "service" || this.asset.function === "service");
    return this.select(
      "fn",
      t("shell.devices.form.fn"),
      draft.fn,
      fns.map((fn): [string, string] => [fn, t(`shell.devices.fn.${fn}`)]),
    );
  }

  private renderCircuitSelect(draft: Draft) {
    return this.select("circuit", t("shell.devices.form.circuit"), draft.circuit, [
      ["", t("shell.devices.form.noCircuit")],
      ...this.house.circuits.map((c): [string, string] => [c.id, c.name]),
    ]);
  }

  private select(name: keyof Draft, label: string, value: string, options: [string, string][]) {
    return html`<label
      >${label}
      <select
        name=${name}
        @change=${(e: Event) => this.patch({ [name]: (e.target as HTMLSelectElement).value })}
      >
        ${options.map(([id, text]) => html`<option value=${id} ?selected=${id === value}>${text}</option>`)}
      </select>
    </label>`;
  }

  private patch(patch: Partial<Draft>): void {
    if (this.draft) this.draft = { ...this.draft, ...patch };
  }

  private readonly save = (event: Event) => {
    event.preventDefault();
    const draft = this.draft;
    if (!draft) return;
    void guardedOnce(this, async () => {
      const body: AssetUpdateBody = {
        ...{ function: draft.fn, name: draft.name.trim(), room: draft.room || null },
        ...{ circuit: IN_CIRCUIT.has(draft.fn) ? draft.circuit || null : null },
        ...{ settings: this.asset.settings },
        icon: draft.icon ? (draft.icon as AssetUpdateBody["icon"]) : null,
      };
      await api(`/api/v1/assets/${this.asset.id}`, { method: "PUT", body });
      this.draft = null;
      this.changed();
    });
  };

  private changed(): void {
    this.dispatchEvent(new Event("voltgate-devices-changed", { bubbles: true, composed: true }));
  }
}

customElements.define("voltgate-asset-card", AssetCard);
