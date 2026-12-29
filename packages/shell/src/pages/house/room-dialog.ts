// Raum anlegen bzw. bearbeiten: Name, Etage (Auswahl, mobil als Segment), Symbol, Geräte im Raum,
// „Raum löschen“ (nur ohne Geräte) und „Übernehmen“. Die Seite zeigt das Element als Panel (Desktop)
// oder im Sheet (mobil). Nach jeder Änderung meldet es `voltgate-house-changed`.
import { ROOM_ICONS, type Asset, type Floor, type Room, type RoomBody } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guardedOnce } from "../../errors.js";
import { ignoreHeldEnter } from "../../form.js";
import { t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { floorLabel, floorsTopDown } from "./house-model.js";

/** Wert der Etagen-Auswahl für „Außen“ (Etage `null`) */
const OUTSIDE = "outside";

export class RoomEditor extends LitElement {
  static override properties = {
    room: { attribute: false },
    floor: { attribute: false },
    floors: { attribute: false },
    assets: { attribute: false },
    compact: { type: Boolean },
    name: { state: true },
    chosenFloor: { state: true },
    icon: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .fields {
        display: grid;
        gap: var(--voltgate-space-3);
      }
      .field-label {
        font-size: var(--voltgate-font-size-sm);
        color: var(--voltgate-color-muted);
      }
      .actions {
        display: flex;
        justify-content: space-between;
        gap: var(--voltgate-space-2);
        margin-top: var(--voltgate-space-2);
      }
    `,
  ];
  /** Bearbeiteter Raum, `null` für einen neuen */
  declare room: Room | null;
  /** Etage eines neuen Raums (`null` = Außen) */
  declare floor: string | null;
  declare floors: Floor[];
  /** Geräte im Raum */
  declare assets: Asset[];
  /** Mobil: Etage als Segment */
  declare compact: boolean;
  declare name: string;
  declare chosenFloor: string | null;
  declare icon: string;
  declare error: string;
  declare busy: boolean;
  private shownRoom: Room | null | undefined;

  constructor() {
    super();
    Object.assign(this, { room: null, floor: null, floors: [], assets: [], compact: false });
    Object.assign(this, { name: "", chosenFloor: null, icon: "home", error: "" });
    this.busy = false;
  }

  /** Felder aus dem Raum übernehmen, wenn ein anderer gewählt wird */
  protected override willUpdate(): void {
    if (this.shownRoom === this.room && this.shownRoom !== undefined) return;
    this.shownRoom = this.room;
    this.name = this.room?.name ?? "";
    this.chosenFloor = this.room ? this.room.floor : this.floor;
    this.icon = this.room?.icon ?? "home";
    this.error = "";
  }

  override render() {
    return html`<form @submit=${this.submit} @keydown=${ignoreHeldEnter}>
      <label
        >${t("shell.house.room.name")}
        <input
          name="name"
          maxlength="40"
          .value=${this.name}
          @input=${(e: Event) => (this.name = (e.target as HTMLInputElement).value)}
      /></label>
      ${this.renderFloor()} ${this.renderIcons()} ${this.room ? this.renderDevices() : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderActions()}
    </form>`;
  }

  private floorOptions() {
    const floors = floorsTopDown(this.floors).map((floor) => ({
      value: floor.id,
      label: floorLabel(floor.level, floor.name, t),
    }));
    return [
      ...floors,
      {
        value: OUTSIDE,
        label: { short: t("shell.house.outside"), name: t("shell.house.outside") },
      },
    ];
  }

  private renderFloor() {
    const value = this.chosenFloor ?? OUTSIDE;
    return this.compact ? this.renderSegment(value) : this.renderSelect(value);
  }

  /** Mobil: Kurzformen als Segment (KG, EG, OG, Außen) */
  private renderSegment(value: string) {
    const options = this.floorOptions().map((o) => ({ value: o.value, label: o.label.short }));
    return html`<div class="fields">
      <span class="field-label">${t("shell.house.room.floor")}</span>
      <voltgate-mode-switch
        .options=${options}
        value=${value}
        label=${t("shell.house.room.floor")}
        @voltgate-change=${(e: CustomEvent<{ value: string }>) => this.chooseFloor(e.detail.value)}
      ></voltgate-mode-switch>
    </div>`;
  }

  private renderSelect(value: string) {
    return html`<label
      >${t("shell.house.room.floor")}
      <select
        name="floor"
        @change=${(e: Event) => this.chooseFloor((e.target as HTMLSelectElement).value)}
      >
        ${this.floorOptions().map(
          (o) =>
            html`<option value=${o.value} ?selected=${o.value === value}>
              ${o.value === OUTSIDE ? o.label.name : `${o.label.name} (${o.label.short})`}
            </option>`,
        )}
      </select>
    </label>`;
  }

  private chooseFloor(value: string): void {
    this.chosenFloor = value === OUTSIDE ? null : value;
  }

  private renderIcons() {
    const options = ROOM_ICONS.map((icon) => ({
      value: icon,
      label: t(`shell.house.icons.${icon}`),
    }));
    return html`<div class="fields">
      <span class="field-label" aria-hidden="true">${t("shell.house.room.icon")}</span>
      <voltgate-icon-picker
        .options=${options}
        value=${this.icon}
        label=${t("shell.house.room.icon")}
        @voltgate-change=${(e: CustomEvent<{ value: string }>) => (this.icon = e.detail.value)}
      ></voltgate-icon-picker>
    </div>`;
  }

  private renderDevices() {
    return html`<div class="fields">
      <span class="field-label">${t("shell.house.room.devices")}</span>
      ${
        this.assets.length === 0
          ? html`<span class="muted">${t("shell.house.room.noDevices")}</span>`
          : html`<div class="list" data-testid="room-devices">
              ${this.assets.map((asset) => html`<div class="li"><span class="t">${asset.name}</span></div>`)}
            </div>`
      }
    </div>`;
  }

  private renderActions() {
    const blocked = this.assets.length > 0;
    const label = this.room ? t("shell.house.room.apply") : t("shell.house.room.create");
    return html`<div class="actions">
        ${this.room ? this.renderDelete(blocked) : html`<span></span>`}
        <voltgate-button variant="primary" size="sm" type="submit" ?disabled=${this.busy}
          >${label}</voltgate-button
        >
      </div>
      ${
        this.room && blocked
          ? html`<p class="muted">${t("shell.house.room.deleteBlocked")}</p>`
          : nothing
      }`;
  }

  /** „Raum löschen“ nur ohne Geräte im Raum */
  private renderDelete(blocked: boolean) {
    return html`<voltgate-button
      variant="danger"
      size="sm"
      icon="trash"
      ?disabled=${blocked || this.busy}
      @click=${this.deleteRoom}
      >${t("shell.house.room.delete")}</voltgate-button
    >`;
  }

  private readonly submit = (event: Event) => {
    event.preventDefault();
    void guardedOnce(this, async () => {
      const body: RoomBody = {
        name: this.name.trim(),
        floor: this.chosenFloor,
        icon: this.icon as RoomBody["icon"],
      };
      const path = this.room ? `/api/v1/house/rooms/${this.room.id}` : "/api/v1/house/rooms";
      const saved = await api<Room>(path, { method: this.room ? "PUT" : "POST", body });
      this.changed({ room: saved.id });
    });
  };

  private readonly deleteRoom = () =>
    guardedOnce(this, async () => {
      if (!this.room) return;
      await api(`/api/v1/house/rooms/${this.room.id}`, { method: "DELETE" });
      this.changed({ room: null });
    });

  private changed(detail: { room: string | null }): void {
    this.dispatchEvent(
      new CustomEvent("voltgate-house-changed", { detail, bubbles: true, composed: true }),
    );
  }
}

customElements.define("voltgate-room-editor", RoomEditor);
