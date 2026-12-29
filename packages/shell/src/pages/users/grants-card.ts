// Abschnitt „Darf schalten“ in der Karte eines Users: Räume mit „· ganzer Raum“ (auch teilweise) und
// ihre freigebbaren Geräte; Geräte ohne „Schalten erlauben“ mit Schloss. Speichert über `save()`, das
// die Seite beim „Speichern“ der Karte aufruft (Freigaben als ganze Liste).
import type { AssetList, DeviceList, HouseInfo, UserInfo } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { api } from "../../api.js";
import { guarded } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { floorLabel } from "../house/house-model.js";
import {
  grantCount,
  grantTree,
  roomState,
  toggleRoom,
  type GrantItem,
  type GrantRoom,
} from "./users-model.js";

export class GrantsCard extends LitElement {
  static override properties = {
    user: { attribute: false },
    tree: { state: true },
    grants: { state: true },
    error: { state: true },
  };
  static override styles = css`
    :host {
      display: block;
      margin-top: var(--voltgate-space-4);
    }
    h3 {
      display: flex;
      justify-content: space-between;
      gap: var(--voltgate-space-2);
      margin: 0 0 var(--voltgate-space-2);
      font-size: var(--voltgate-font-size-body);
    }
    h3 small,
    .room small,
    .locked small {
      color: var(--voltgate-color-muted);
      font-weight: normal;
    }
    .room {
      padding: var(--voltgate-space-2) 0;
      border-top: 1px solid var(--voltgate-color-divider);
    }
    .items {
      display: grid;
      gap: var(--voltgate-space-1);
      /* links: Kästchen (18 px) und Abstand zum Raum darüber */
      padding: var(--voltgate-space-1) 0 0 calc(18px + var(--voltgate-space-2));
    }
    .locked {
      display: inline-flex;
      align-items: center;
      gap: var(--voltgate-space-2);
      color: var(--voltgate-color-muted);
    }
    .error {
      color: var(--voltgate-color-danger);
    }
  `;
  declare user: UserInfo;
  declare tree: GrantRoom[] | undefined;
  /** Entwurf der Freigaben (gespeichert erst mit „Speichern“) */
  declare grants: string[];
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { tree: undefined, grants: [], error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, () => this.load());
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("user")) this.grants = [...this.user.grants];
  }

  override render() {
    if (!this.tree) return this.error ? this.renderError() : nothing;
    const { granted, total } = grantCount(this.tree, this.grants);
    return html`<section data-testid="grants" aria-label=${t("shell.users.grants.title")}>
      <h3>
        ${t("shell.users.grants.title")}
        <small>${t("shell.users.grants.count", { granted, total })}</small>
      </h3>
      ${this.tree.length === 0 ? html`<p class="hint">${t("shell.users.grants.empty")}</p>` : nothing}
      ${this.tree.map((room) => this.renderRoom(room))} ${this.renderError()}
    </section>`;
  }

  private renderRoom(room: GrantRoom) {
    const state = roomState(room, this.grants);
    const open = room.items.some((item) => !item.locked);
    return html`<div class="room" data-room=${room.key}>
      <voltgate-checkbox
        ?checked=${state === "all"}
        ?indeterminate=${state === "some"}
        ?disabled=${!open}
        @voltgate-change=${() => (this.grants = toggleRoom(room, this.grants))}
        >${this.roomName(room)}
        <small>· ${t("shell.users.grants.wholeRoom")}</small></voltgate-checkbox
      >
      <div class="items">${room.items.map((item) => this.renderItem(item))}</div>
    </div>`;
  }

  private renderItem({ asset, locked }: GrantItem) {
    if (locked) {
      return html`<span class="locked" data-asset=${asset.id}>
        <voltgate-icon name="lock" size="14"></voltgate-icon>${asset.name}
        <small>${t("shell.users.grants.locked")}</small>
      </span>`;
    }
    return html`<voltgate-checkbox
      data-asset=${asset.id}
      ?checked=${this.grants.includes(asset.id)}
      @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) => this.toggle(asset.id, e.detail.checked)}
      >${asset.name}</voltgate-checkbox
    >`;
  }

  /** „Küche“ bzw. „Ohne Raum“; mit der Etage in Kurzform („EG“) */
  private roomName(room: GrantRoom): string {
    if (!room.room) return t("shell.devices.group.none");
    if (!room.floor) return room.room.name;
    return `${room.room.name} · ${floorLabel(room.floor.level, room.floor.name, t).short}`;
  }

  private renderError() {
    return this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing;
  }

  private toggle(id: string, checked: boolean): void {
    const others = this.grants.filter((each) => each !== id);
    this.grants = checked ? [...others, id] : others;
  }

  /** Speichert die Freigaben; ein Fehler endet beim Aufrufer (Karte des Benutzers) */
  async save(): Promise<void> {
    const url = `/api/v1/users/${this.user.id}/grants`;
    await api<UserInfo>(url, { method: "PUT", body: { assets: this.grants } });
  }

  private async load(): Promise<void> {
    const [assets, devices, house] = await Promise.all([
      api<AssetList>("/api/v1/assets"),
      api<DeviceList>("/api/v1/devices"),
      api<HouseInfo>("/api/v1/house"),
    ]);
    this.tree = grantTree(assets.assets, devices.devices, house.rooms, house.floors);
  }
}

customElements.define("voltgate-grants-card", GrantsCard);
