// Gruppen der Geräteliste: auf dem Desktop eine Tabelle mit Gruppenzeilen (Gerät, Funktion, Leistung,
// Steuerung, Status), auf dem Telefon je Raum eine Karte mit Gerätezeilen und kompaktem Modus.
// Eine Zeile öffnet das Gerät; der Modus-Schalter setzt den Modus, ohne die Zeile zu öffnen.
// „Nicht eingeordnet“ zeigt Verbindungen ohne Gerät („· Verbindung“) und unvollständig eingeordnete
// („· noch frei: <Funktion>“ bzw. „· noch nicht alle Messwerte genutzt“) und meldet `voltgate-assign`
// bzw. (nur ohne Gerät) `voltgate-remove-connection` mit `{device}`; dazu aktive Addons ohne Gerät
// mit „Gerät anlegen“ (`#/devices/new/<addon>`).
import { assetIcon } from "@voltgate/sdk/internal";
import type { SwitchSession } from "@voltgate/sdk/view";
import type {
  Asset,
  ConsumerMode,
  ConsumerStatus,
  DeviceInfo,
  LiveNode,
  Scope,
  StrategyInfo,
} from "@voltgate/sdk/schema";
import { FUNCTION_TONES, formatValue, tableStyles, toneColor } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { navigate } from "../../router.js";
import { devicePath, newDevicePath } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { floorLabel } from "../house/house-model.js";
import type { Maker } from "./add-model.js";
import { modeOptions } from "./consumer-model.js";
import { FavoritesController } from "./favorites.js";
import {
  controlOf,
  statusOf,
  type Control,
  type DeviceGroup,
  type PendingConnection,
} from "./list-model.js";

/** Was die Zeilen zum Zeichnen brauchen; die Seite hält die Daten */
export interface DeviceLookups {
  consumers: ReadonlyMap<string, ConsumerStatus>;
  live: ReadonlyMap<string, LiveNode>;
  devices: ReadonlyMap<string, DeviceInfo>;
  strategies: readonly StrategyInfo[];
  scope: Scope | null;
  /** Sitzung für `canSwitch` */
  session: SwitchSession;
  typeName: (device: string) => string;
  /** Hauptwert eines Dienstes (z. B. Strompreis) */
  serviceValue: (device: string) => string;
}

const GROUP_STYLES = css`
  th.star,
  td.star {
    width: 28px;
    color: var(--voltgate-color-muted);
  }
  tbody tr[data-asset] {
    cursor: pointer;
  }
  tbody tr[data-asset]:hover {
    background: var(--voltgate-color-surface-sunken);
  }
  .dn {
    display: flex;
    align-items: center;
    gap: var(--voltgate-space-2-5);
  }
  .dn a {
    color: var(--voltgate-color-text);
    font-weight: 600;
    text-decoration: none;
  }
  .dn small {
    display: block;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .di {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border-radius: var(--voltgate-radius-control);
    background: color-mix(in srgb, var(--tone) 10%, transparent);
    color: var(--tone);
  }
  .fn {
    color: var(--tone);
    font-size: var(--voltgate-font-size-label);
    font-weight: 600;
  }
  .lock {
    display: inline-flex;
    align-items: center;
    gap: var(--voltgate-space-1-5);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-label);
  }
  .conn {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--voltgate-space-2);
  }
  .conn .grow {
    flex: 1;
  }
  .rows > voltgate-device-row {
    cursor: pointer;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
`;

function toneOf(fn: Asset["function"]): string {
  return toneColor(FUNCTION_TONES[fn]);
}

function watts(value: number | null): string {
  const formatted = formatValue(value, "W", store.i18n.locale);
  return `${formatted.number} ${formatted.unit}`;
}

/** Halt beim Modus-Schalter: der Klick öffnet nicht die Zeile */
const stop = (event: Event) => event.stopPropagation();

export class DeviceGroups extends LitElement {
  static override properties = {
    groups: { attribute: false },
    lookups: { attribute: false },
    wide: { type: Boolean },
    busy: { type: Boolean },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles, tableStyles, GROUP_STYLES];
  declare groups: DeviceGroup[];
  declare lookups: DeviceLookups;
  declare wide: boolean;
  /** Eine Verbindung wird entfernt */
  declare busy: boolean;
  declare error: string;
  /** Stern je Zeile (nur mit Sitzung) */
  private readonly favorites = new FavoritesController(this);

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { groups: [], wide: true, busy: false, error: "" });
  }

  /** Spalten der Tabelle: mit Sitzung eine mehr für den Stern */
  private get columns(): number {
    return this.favorites.enabled ? 7 : 6;
  }

  override render() {
    return html`${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    ${this.wide ? this.renderTable() : this.groups.map((group) => this.renderCard(group))}`;
  }

  private renderTable() {
    const sr = html`<span class="sr-only">${t("shell.devices.col.open")}</span>`;
    return html`<div class="table-wrap">
      <table class="table" data-testid="device-table">
        <thead>
          <tr>
            ${["device", "fn"].map((key) => html`<th>${t(`shell.devices.col.${key}`)}</th>`)}
            <th class="num">${t("shell.devices.col.power")}</th>
            ${["control", "status"].map((key) => html`<th>${t(`shell.devices.col.${key}`)}</th>`)}
            ${this.renderStarHead()}
            <th>${sr}</th>
          </tr>
        </thead>
        <tbody>
          ${this.groups.map((group) => this.renderGroupRows(group))}
        </tbody>
      </table>
    </div>`;
  }

  private renderGroupRows(group: DeviceGroup) {
    return html`<tr class="grp" data-group=${group.key}>
        <td colspan=${this.columns}>${groupTitle(group)}</td>
      </tr>
      ${group.assets.map((asset) => this.renderRow(asset))}
      ${group.devices.map((pending) => this.renderConnectionRow(pending))}
      ${group.addons.map((maker) => this.renderIdleRow(maker))}`;
  }

  private renderRow(asset: Asset) {
    return html`<tr data-asset=${asset.id} @click=${() => navigate(devicePath(asset.id))}>
      <td>${this.renderName(asset)}</td>
      <td>
        <span class="fn" style="--tone: ${toneOf(asset.function)}"
          >${t(`shell.devices.fn.${asset.function}`)}</span
        >
      </td>
      <td class="num" data-testid="power">${this.powerText(asset)}</td>
      <td @click=${stop}>${this.renderControl(asset, false)}</td>
      <td>${this.renderStatus(asset)}</td>
      ${this.renderStarCell(asset)}
      <td><voltgate-icon name="chev-r" size="16"></voltgate-icon></td>
    </tr>`;
  }

  private renderStarHead() {
    if (!this.favorites.enabled) return nothing;
    return html`<th class="star" aria-label=${t("shell.devices.favorite.column")}>
      <voltgate-icon name="star" size="14"></voltgate-icon>
    </th>`;
  }

  /** Stern setzt bzw. löscht den Favoriten, ohne die Zeile zu öffnen (Dienste ohne Stern) */
  private renderStarCell(asset: Asset) {
    if (!this.favorites.enabled) return nothing;
    if (asset.function === "service") return html`<td></td>`;
    return html`<td class="star" @click=${stop}>
      <voltgate-star
        size="16"
        .pressed=${live(this.favorites.has(asset.id))}
        label=${t("shell.devices.favorite.toggle", { name: asset.name })}
        @voltgate-change=${(e: CustomEvent<{ pressed: boolean }>) =>
          void this.favorites.toggle(asset.id, e.detail.pressed)}
      ></voltgate-star>
    </td>`;
  }

  private renderName(asset: Asset) {
    const provides = this.lookups.devices.get(asset.device)?.provides ?? [];
    return html`<div class="dn">
      <span class="di" style="--tone: ${toneOf(asset.function)}"
        ><voltgate-icon name=${assetIcon(asset, provides)} size="17"></voltgate-icon
      ></span>
      <div>
        <a href="#${devicePath(asset.id)}" @click=${stop}>${asset.name}</a>
        <small>${this.lookups.typeName(asset.device)}</small>
      </div>
    </div>`;
  }

  /** Leistung live; Speicher mit Ladestand, Dienste mit ihrem Hauptwert */
  private powerText(asset: Asset): string {
    if (asset.function === "service") return this.lookups.serviceValue(asset.device);
    const node = this.lookups.live.get(asset.id);
    const power = node?.power ?? null;
    if (power === null) return "–";
    const soc = node?.soc;
    return typeof soc === "number" ? `${watts(power)} · ${Math.round(soc)} %` : watts(power);
  }

  private renderStatus(asset: Asset) {
    const device = this.lookups.devices.get(asset.device);
    const time = (ms: number) =>
      new Intl.DateTimeFormat(store.i18n.locale, { hour: "2-digit", minute: "2-digit" }).format(ms);
    const status = statusOf(this.lookups.consumers.get(asset.id), device, time);
    return html`<voltgate-badge variant=${status.variant} data-testid="status"
      >${t(status.key, status.params)}</voltgate-badge
    >`;
  }

  private renderControl(asset: Asset, compact: boolean) {
    const { consumers, session, strategies } = this.lookups;
    const control = controlOf(asset, consumers.get(asset.id), session, strategies);
    return renderControlOf(control, compact, (mode) => void this.setMode(asset, mode), asset.name);
  }

  private renderConnectionRow(pending: PendingConnection) {
    return html`<tr data-device=${pending.device.id}>
      <td colspan=${this.columns}>${this.renderConnection(pending)}</td>
    </tr>`;
  }

  /**
   * Verbindung ohne Gerät bzw. unvollständig eingeordnet: Name, Typ mit Zustand und für den Admin
   * „Einordnen“ (und ohne Gerät „Entfernen“)
   */
  private renderConnection(pending: PendingConnection) {
    const { device } = pending;
    const admin = this.lookups.scope === "admin";
    return html`<div class="conn" data-device=${this.wide ? nothing : device.id}>
      <b>${device.name}</b>
      <span class="muted grow" data-testid="pending"
        >${this.lookups.typeName(device.id)} · ${pendingText(pending)}</span
      >
      ${admin ? this.renderConnectionActions(pending) : nothing}
    </div>`;
  }

  private renderConnectionActions({ device, partial }: PendingConnection) {
    const emit = (name: string) =>
      this.dispatchEvent(
        new CustomEvent(name, { detail: { device }, bubbles: true, composed: true }),
      );
    return html`<voltgate-button size="sm" variant="primary" @click=${() => emit("voltgate-assign")}
        >${t("shell.devices.assign")}</voltgate-button
      >
      ${
        partial
          ? nothing
          : html`<voltgate-button
              size="sm"
              ?disabled=${this.busy}
              @click=${() => emit("voltgate-remove-connection")}
              >${t("shell.devices.removeConnection")}</voltgate-button
            >`
      }`;
  }

  private renderIdleRow(maker: Maker) {
    return html`<tr data-addon=${maker.addon}>
      <td colspan=${this.columns}>${this.renderIdle(maker)}</td>
    </tr>`;
  }

  /** Aktives Addon ohne Gerät: Name, Hinweis und „Gerät anlegen“ (nur der Admin sieht die Zeile) */
  private renderIdle(maker: Maker) {
    return html`<div class="conn" data-addon=${this.wide ? nothing : maker.addon}>
      <b>${maker.name}</b>
      <span class="muted grow" data-testid="idle-addon">${t("shell.devices.group.idleAddon")}</span>
      <voltgate-button size="sm" variant="primary" href="#${newDevicePath(maker.addon)}"
        >${t("shell.devices.createDevice")}</voltgate-button
      >
    </div>`;
  }

  /** Telefon: je Gruppe eine Karte mit Gerätezeilen */
  private renderCard(group: DeviceGroup) {
    return html`<voltgate-card heading=${groupName(group)} data-group=${group.key}>
      ${
        group.floor !== undefined
          ? html`<span slot="actions" class="muted">${floorShort(group)}</span>`
          : nothing
      }
      <div class="rows">
        ${group.assets.map((asset) => this.renderDeviceRow(asset))}
        ${group.devices.map((pending) => this.renderConnection(pending))}
        ${group.addons.map((maker) => this.renderIdle(maker))}
      </div>
    </voltgate-card>`;
  }

  private renderDeviceRow(asset: Asset) {
    const status = statusOf(
      this.lookups.consumers.get(asset.id),
      this.lookups.devices.get(asset.device),
      (ms) => new Intl.DateTimeFormat(store.i18n.locale, { timeStyle: "short" }).format(ms),
    );
    const provides = this.lookups.devices.get(asset.device)?.provides ?? [];
    return html`<voltgate-device-row
      data-asset=${asset.id}
      fn=${asset.function}
      icon=${assetIcon(asset, provides)}
      name=${asset.name}
      status=${`${this.powerText(asset)} · ${t(status.key, status.params)}`}
      @click=${() => navigate(devicePath(asset.id))}
      ><span slot="control" @click=${stop}
        >${this.renderControl(asset, true)}</span
      ></voltgate-device-row
    >`;
  }

  private setMode(asset: Asset, mode: ConsumerMode): Promise<void> {
    return guarded(this, async () => {
      await api(`/api/v1/consumers/${asset.id}/mode`, { method: "PUT", body: { mode } });
    });
  }
}

/** Modus als Knöpfe ⏻ und ☀ wie in der Übersicht; ein Klick auf den gefüllten schaltet aus */
function renderModeButtons(mode: ConsumerMode, onMode: (mode: ConsumerMode) => void, name: string) {
  return html`<voltgate-mode-buttons
    label=${t("shell.devices.modeOf", { name })}
    .options=${modeOptions(t)}
    .value=${live(mode)}
    @voltgate-change=${(e: CustomEvent<{ value: ConsumerMode }>) => onMode(e.detail.value)}
  ></voltgate-mode-buttons>`;
}

function strategyText(name: string | null): string {
  return name === null
    ? t("shell.devices.normal")
    : t("shell.devices.strategyMode", { name: t(name) });
}

/** Steuerung als Schalter, Modus mit Schloss, „Nur Messen“ oder Strategie des Speichers */
export function renderControlOf(
  control: Control,
  compact: boolean,
  onMode: (mode: ConsumerMode) => void,
  name: string,
) {
  switch (control.kind) {
    case "switch":
      return renderModeButtons(control.mode, onMode, name);
    case "mode":
      return lockText(t(`core.control.mode.${control.mode}`));
    case "measure":
      return lockText(compact ? "" : t("shell.devices.measure"), t("shell.devices.measure"));
    case "strategy":
      return html`<span class="muted">${strategyText(control.name)}</span>`;
    default:
      return nothing;
  }
}

function lockText(text: string, label = text) {
  return html`<span class="lock" title=${label}
    ><voltgate-icon name="lock" size="14"></voltgate-icon>${text}</span
  >`;
}

/** „Verbindung“, „noch frei: <Funktion>“ bzw. „noch nicht alle Messwerte genutzt“ */
function pendingText({ partial, missing }: PendingConnection): string {
  if (!partial) return t("shell.devices.group.connection");
  if (missing === null) return t("shell.devices.group.unused");
  return t("shell.devices.group.missing", { fn: t(`shell.devices.fn.${missing}`) });
}

function floorShort(group: DeviceGroup): string {
  const floor = group.floor;
  return floor ? floorLabel(floor.level, floor.name, t).short : t("shell.house.outside");
}

function groupName(group: DeviceGroup): string {
  return group.room ? group.room.name : t(`shell.devices.group.${group.kind}`);
}

/** „Technikraum · KG“ bzw. „Garage · Außen“, sonst der Name der Gruppe */
function groupTitle(group: DeviceGroup): string {
  return group.room ? `${group.room.name} · ${floorShort(group)}` : groupName(group);
}

customElements.define("voltgate-device-groups", DeviceGroups);
