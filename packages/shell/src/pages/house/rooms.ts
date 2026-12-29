// Reiter „Etagen & Räume“: Karte „Etagen“ (Anzahl, „unterste ist Keller“, je Etage von oben nach
// unten Name mit Stift zum Umbenennen, „+ Raum“ und Raumkacheln), Karte „Außen“ und der Raum im Panel (Desktop)
// bzw. im Sheet (mobil). Leistung der Räume live aus `site.live`.
import type { Asset, AssetList, Floor, HouseInfo, LiveNode, SiteLive } from "@voltgate/sdk/schema";
import { formatValue } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { WideController } from "../../media.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { subscribe } from "../../ws.js";
import "./floor-dialog.js";
import { floorLabel, floorsTopDown, roomTiles, type RoomTile } from "./house-model.js";
import "./room-dialog.js";

/** Gewählter Raum bzw. neuer Raum auf einer Etage (`null` = Außen) */
type Selection = { room: string } | { floor: string | null } | null;

const ROOM_STYLES = css`
  .cols {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 300px;
    gap: var(--voltgate-layout-gap);
    align-items: start;
  }
  .floor-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--voltgate-space-2);
  }
  .floor {
    display: flex;
    gap: var(--voltgate-space-3);
    align-items: flex-start;
    padding: var(--voltgate-space-2-5) 0;
    border-top: 1px solid var(--voltgate-color-divider);
  }
  .floor:first-of-type {
    border-top: 0;
  }
  .fl {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 120px;
    flex: none;
  }
  .fl small {
    color: var(--voltgate-color-muted);
  }
  .fname {
    display: inline-flex;
    align-items: center;
    gap: var(--voltgate-space-0-5);
  }
  .rename {
    display: inline-flex;
    margin: calc(-1 * var(--voltgate-space-1)) 0;
    padding: var(--voltgate-space-1);
    border: 0;
    border-radius: var(--voltgate-radius-control);
    background: none;
    color: var(--voltgate-color-muted);
    cursor: pointer;
  }
  .rename:hover {
    color: var(--voltgate-color-primary);
  }
  .rename:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
  }
  .rooms {
    display: flex;
    flex-wrap: wrap;
    gap: var(--voltgate-space-2-5);
    flex: 1;
  }
  .room {
    width: 150px;
    display: flex;
    flex-direction: column;
    gap: var(--voltgate-space-1);
    padding: var(--voltgate-space-2-5) var(--voltgate-space-2-5);
    border: 1px solid var(--voltgate-color-border);
    border-radius: var(--voltgate-radius-control);
    background: var(--voltgate-color-surface);
    color: var(--voltgate-color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .room .h {
    display: flex;
    align-items: center;
    gap: var(--voltgate-space-2);
    font-weight: 600;
  }
  .room small {
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .room[aria-pressed="true"] {
    border-color: var(--voltgate-color-primary);
    outline: 2px solid var(--voltgate-color-tint-primary);
  }
  .room:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
  }
  @media (max-width: 899px) {
    .cols {
      grid-template-columns: minmax(0, 1fr);
    }
    .floor {
      flex-direction: column;
    }
    .fl {
      width: auto;
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--voltgate-space-1-5);
    }
    .room {
      width: calc(50% - var(--voltgate-space-2-5) / 2);
      box-sizing: border-box;
    }
  }
`;

export class HouseRooms extends LitElement {
  static override properties = {
    house: { state: true },
    assets: { state: true },
    live: { state: true },
    selection: { state: true },
    renaming: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles, ROOM_STYLES];
  declare house: HouseInfo | undefined;
  declare assets: Asset[];
  declare live: LiveNode[];
  declare selection: Selection;
  declare renaming: Floor | null;
  declare error: string;
  private readonly media = new WideController(this);
  private unsubscribe: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { house: undefined, assets: [], live: [], selection: null });
    Object.assign(this, { renaming: null, error: "" });
    this.addEventListener("voltgate-house-changed", (e) =>
      this.onChanged((e as CustomEvent<{ room: string | null }>).detail.room),
    );
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
    this.unsubscribe = subscribe(
      "site.live",
      (payload) => (this.live = (payload as SiteLive).nodes),
    );
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.unsubscribe?.();
  }

  private load(): Promise<void> {
    return guarded(this, async () => {
      const [house, assets] = await Promise.all([
        api<HouseInfo>("/api/v1/house"),
        api<AssetList>("/api/v1/assets"),
      ]);
      Object.assign(this, { house, assets: assets.assets });
    });
  }

  /** Nach dem Speichern: neu laden, den Raum gewählt lassen (Desktop) bzw. das Sheet schließen */
  private onChanged(room: string | null): void {
    this.renaming = null;
    this.selection = room !== null && this.media.wide ? { room } : null;
    void this.load();
  }

  override render() {
    const house = this.house;
    if (!house)
      return this.error
        ? html`<p class="error" role="alert">${this.error}</p>`
        : html`<p class="hint">${t("shell.loading")}</p>`;
    return html`${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <div class="cols">
        <div class="stack">${this.renderFloors(house)} ${this.renderOutside()}</div>
        ${this.media.wide ? this.renderPanel(house) : this.renderSheet(house)}
      </div>
      <voltgate-floor-dialog
        .floor=${this.renaming}
        @voltgate-close=${() => (this.renaming = null)}
      ></voltgate-floor-dialog>`;
  }

  private renderFloors(house: HouseInfo) {
    return html`<voltgate-card heading=${t("shell.house.floors")} data-testid="floors">
      <div slot="actions" class="floor-head">${this.renderFloorControls(house.floors)}</div>
      ${floorsTopDown(house.floors).map((floor) => {
        const label = floorLabel(floor.level, floor.name, t);
        return this.renderRow(label.short, label.name, floor.id, floor);
      })}
    </voltgate-card>`;
  }

  /** `live`: Nach einem Fehler zeigen Zähler und Schalter wieder den gespeicherten Stand */
  private renderFloorControls(floors: Floor[]) {
    const basement = floors.some((floor) => floor.level < 0);
    return html`<span class="muted">${t("shell.house.floorCount")}</span>
      <voltgate-stepper
        .value=${live(floors.length)}
        min=${basement ? 2 : 1}
        max="20"
        label=${t("shell.house.floorCount")}
        @voltgate-change=${(e: CustomEvent<{ value: number }>) =>
          this.setFloors(e.detail.value, basement)}
      ></voltgate-stepper>
      <span class="muted">${t("shell.house.basement")}</span>
      <voltgate-toggle
        .checked=${live(basement)}
        label=${t("shell.house.basement")}
        @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) =>
          this.setFloors(Math.max(floors.length, e.detail.checked ? 2 : 1), e.detail.checked)}
      ></voltgate-toggle>`;
  }

  /** Anzahl samt Keller wie in der API; ein Fehler (Etage mit Räumen) lädt den alten Stand */
  private setFloors(count: number, basement: boolean): Promise<void> {
    return guarded(this, async () => {
      try {
        await api("/api/v1/house/floors", { method: "PUT", body: { count, basement } });
      } finally {
        await this.load();
      }
    });
  }

  private renderOutside() {
    return html`<voltgate-card data-testid="outside">
      ${this.renderRow(t("shell.house.outside"), t("shell.house.outsideHint"), null, null)}
    </voltgate-card>`;
  }

  /** Zeile einer Etage bzw. „Außen“: links Name und Knöpfe, rechts die Räume */
  private renderRow(short: string, name: string, floor: string | null, rename: Floor | null) {
    const tiles = roomTiles(this.house?.rooms ?? [], floor, this.assets, this.live);
    return html`<div class="floor" data-floor=${floor ?? "outside"}>
      <div class="fl">
        <b>${short}</b>
        <span class="fname"
          ><small>${name}</small>${rename ? this.renderRename(rename, name) : nothing}</span
        >
        ${this.renderAdd(floor)}
      </div>
      <div class="rooms">${tiles.map((tile) => this.renderTile(tile))}</div>
    </div>`;
  }

  /** Stift hinter dem Namen der Etage; Name für Screenreader „<Name> umbenennen“ */
  private renderRename(floor: Floor, name: string) {
    return html`<button
      class="rename"
      aria-label=${t("shell.house.floorRename.title", { floor: name })}
      title=${t("shell.house.floorRename.title", { floor: name })}
      @click=${() => (this.renaming = floor)}
    >
      <voltgate-icon name="edit" size="13" stroke="2"></voltgate-icon>
    </button>`;
  }

  private renderAdd(floor: string | null) {
    const label = floor === null ? t("shell.house.addArea") : t("shell.house.addRoom");
    return html`<voltgate-button
      variant="link"
      size="sm"
      icon="plus"
      @click=${() => (this.selection = { floor })}
      >${label}</voltgate-button
    >`;
  }

  private renderTile({ room, count, power }: RoomTile) {
    const selected =
      this.selection !== null && "room" in this.selection && this.selection.room === room.id;
    const value = formatValue(power, "W", store.i18n.locale);
    const devices = t(count === 1 ? "shell.house.deviceOne" : "shell.house.deviceMany", { count });
    return html`<button
      class="room"
      aria-pressed=${selected}
      data-room=${room.id}
      @click=${() => (this.selection = { room: room.id })}
    >
      <span class="h"
        ><voltgate-icon name=${room.icon} size="16" stroke="2"></voltgate-icon>${room.name}</span
      >
      <small>${power === null ? devices : `${devices} · ${value.number} ${value.unit}`}</small>
    </button>`;
  }

  /** Desktop: Panel rechts, ohne Auswahl ein Hinweis */
  private renderPanel(house: HouseInfo) {
    const editor = this.renderEditor(house, false);
    const room = this.selectedRoom(house);
    const heading = room
      ? t("shell.house.room.titleEdit", { name: room.name })
      : t("shell.house.room.titleNew");
    return html`<div class="panel">
      ${
        editor
          ? html`<voltgate-card heading=${heading} data-testid="room-panel"
              >${editor}</voltgate-card
            >`
          : html`<voltgate-card
              ><p class="muted">${t("shell.house.room.choose")}</p></voltgate-card
            >`
      }
    </div>`;
  }

  /** Mobil: Sheet „Raum hinzufügen“ bzw. „Raum bearbeiten“ */
  private renderSheet(house: HouseInfo) {
    const editor = this.renderEditor(house, true);
    if (!editor) return nothing;
    const heading = this.selectedRoom(house)
      ? t("shell.house.room.sheetEdit")
      : t("shell.house.room.sheetNew");
    return html`<voltgate-dialog
      open
      width="420"
      heading=${heading}
      @voltgate-close=${() => (this.selection = null)}
      >${editor}</voltgate-dialog
    >`;
  }

  private selectedRoom(house: HouseInfo) {
    const selection = this.selection;
    return selection && "room" in selection
      ? house.rooms.find((room) => room.id === selection.room)
      : undefined;
  }

  private renderEditor(house: HouseInfo, compact: boolean) {
    const selection = this.selection;
    if (selection === null) return null;
    const room = this.selectedRoom(house) ?? null;
    if ("room" in selection && !room) return null;
    return html`<voltgate-room-editor
      .room=${room}
      .floor=${"floor" in selection ? selection.floor : null}
      .floors=${house.floors}
      .assets=${room ? this.assets.filter((asset) => asset.room === room.id) : []}
      ?compact=${compact}
    ></voltgate-room-editor>`;
  }
}

customElements.define("voltgate-house-rooms", HouseRooms);
