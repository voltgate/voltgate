// Zeilen der Karte „Favoriten & Aktiv“: Gerät mit Icon und Status, davor rechts die Steuerung,
// ganz rechts die Leistung, ohne Linien dazwischen. Geregelte Verbraucher mit den Modus-Knöpfen ⏻ (An
// bzw. Aus) und ☀ (Smart) nach `ctx.canSwitch` (der Knopf des gewählten Modus schaltet aus), sonst Modus
// mit Schloss; eine Handschaltung am Gerät geht dem gesetzten Modus vor. Geräte ohne Modus ohne
// Steuerung. Favoriten tragen einen Stern am Icon. Fehler beim Schalten erscheinen über der Liste. Beim Anordnen lassen sich die Zeilen oben (`sortable`) mit der Maus ziehen. Der Name eines
// Verbrauchers bzw. Speichers öffnet das Popup „Verhalten im Modus Smart“ (nicht beim Anordnen).
import type { Asset, ConsumerMode, ConsumerStatus } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import { consumerModeButtons } from "@voltgate/ui";
import { css, html, LitElement, nothing, type CSSResultGroup } from "lit";
import { live as current } from "lit/directives/live.js";
import type { DeviceRowData, RowAsset } from "./favorites-model.js";
import { OTHERS_HEIGHT, ROW_HEIGHT } from "./fit.js";
import { percentText, powerText } from "./format.js";
import "./outlook-dialog.js";

const ICONS: Record<Asset["function"], string> = {
  grid: "grid",
  producer: "sun",
  storage: "battery",
  consumer: "plug",
  measurement: "gauge",
  service: "tag",
};

/** Abweichungen einer Zeile: Status, ziehbar beim Anordnen, Favorit */
export interface RowOptions {
  status?: string;
  sortable?: boolean;
  favorite?: boolean;
}

/** Icon der Zeile: eigenes Icon des Geräts, sonst nach Funktion; Wallboxen mit Auto */
export function rowIcon({ asset, consumer }: DeviceRowData): string {
  if (asset.icon) return asset.icon;
  return consumer?.kind === "charger" ? "car" : ICONS[asset.function];
}

/** Geräte mit Popup „Verhalten im Modus Smart“: Verbraucher und Speicher */
export function hasOutlook(asset: Pick<Asset, "function">): boolean {
  return asset.function === "consumer" || asset.function === "storage";
}

/** Geregelter Verbraucher (mit Modus); Zähler ohne Schalter nicht */
export function isControlled(
  row: DeviceRowData,
): row is DeviceRowData & { consumer: ConsumerStatus } {
  return row.consumer !== undefined && row.consumer.kind !== "meter";
}

export const ROW_STYLES = css`
  voltgate-device-row {
    box-sizing: border-box;
    min-height: ${ROW_HEIGHT}px;
    border-top: 0;
  }
  /* Desktop: Status in einer Zeile, sonst passen die gezählten Zeilen nicht in die Karte */
  :host(:not([compact])) voltgate-device-row {
    white-space: nowrap;
  }
  /* Schalter rechtsbündig untereinander, auch wenn eine Zeile keinen hat */
  .control {
    display: flex;
    justify-content: flex-end;
    min-width: 4.5rem;
  }
  :host([compact]) .control {
    min-width: 0;
  }
  .lock {
    display: inline-flex;
    align-items: center;
    gap: var(--voltgate-space-1);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  /* Spalten wie in voltgate-device-row: Icon 30 px, Abstand 11 px, Text auf Höhe der Namen */
  .note {
    display: grid;
    grid-template-columns: [icon] 30px 11px [list] minmax(0, 1fr) [more] auto;
    align-items: center;
    min-height: ${OTHERS_HEIGHT}px;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-label);
  }
  .note voltgate-icon {
    grid-column: icon;
    justify-self: center;
  }
  .note .list {
    grid-column: list;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .note voltgate-button {
    grid-column: more;
  }
  p {
    margin: 0;
    color: var(--voltgate-color-muted);
  }
  .hint {
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .error {
    color: var(--voltgate-color-danger);
  }
  [draggable="true"] {
    cursor: grab;
  }
`;

/** Basis der Karten: Zeilen, Modus-Schalter, Schloss und Fehler beim Schalten */
export class DeviceRowsCard extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    compact: { type: Boolean },
    arranging: { type: Boolean },
    error: { state: true },
    outlookAsset: { state: true },
  };
  static override styles: CSSResultGroup = ROW_STYLES;
  declare ctx: ViewContext;
  /** Schmale Ansicht (Telefon): Zeilen ohne Spalte für die Steuerung */
  declare compact: boolean;
  /** Zeilen oben lassen sich ziehen */
  declare arranging: boolean;
  declare error: string;
  /** Gerät, dessen Popup „Verhalten im Modus Smart“ offen ist */
  declare outlookAsset: RowAsset | null;

  constructor() {
    super();
    this.compact = false;
    this.arranging = false;
    this.error = "";
    this.outlookAsset = null;
  }

  /**
   * Zeile mit Status (Standard: Begründung bzw. Ladestand), Steuerung im Slot `control` und Leistung
   * rechts; `sortable` = Zeile der Gruppe `devices`
   */
  protected renderRow(row: DeviceRowData, options: RowOptions = {}) {
    const { status = this.statusOf(row), sortable = false, favorite = false } = options;
    const { asset } = row;
    return html`<voltgate-device-row
      data-asset=${asset.id}
      data-consumer=${row.consumer?.id ?? nothing}
      data-sort-group=${sortable ? "devices" : nothing}
      data-sort-key=${sortable ? asset.id : nothing}
      draggable=${sortable && this.arranging ? "true" : nothing}
      ?favorite=${favorite}
      ?name-action=${this.nameLabel(asset) !== undefined}
      name-label=${this.nameLabel(asset) ?? nothing}
      fn=${asset.function}
      icon=${rowIcon(row)}
      name=${asset.name}
      status=${status}
      power=${this.powerOf(row)}
      ><span slot="control" class="control">${this.renderControl(row)}</span></voltgate-device-row
    >`;
  }

  /** Name des Knopfs am Gerätenamen; ohne Popup (andere Funktion, beim Anordnen) `undefined` */
  private nameLabel(asset: RowAsset): string | undefined {
    if (!hasOutlook(asset) || this.arranging) return undefined;
    return this.ctx.t("view-overview.outlook.nameLabel", { name: asset.name });
  }

  /** Klick auf einen Namen (`voltgate-name-click` einer Zeile): Popup für ihr Gerät öffnen */
  protected openOutlook(event: Event, assets: readonly RowAsset[]): void {
    const id = (event.target as HTMLElement).dataset.asset;
    this.outlookAsset = assets.find((asset) => asset.id === id) ?? null;
  }

  /** Begründung der Regelung, beim Speicher der Ladestand */
  protected statusOf({ consumer, node }: DeviceRowData): string {
    if (typeof node?.soc === "number") return percentText(node.soc, this.ctx.locale());
    return consumer?.reason ? this.ctx.t(consumer.reason.key, consumer.reason.params) : "";
  }

  protected powerOf({ consumer, node }: DeviceRowData): string {
    const power = consumer?.power ?? node?.power ?? null;
    return power === null ? "–" : powerText(power, this.ctx.locale());
  }

  /** Modus-Schalter, wenn die Sitzung das Gerät schalten darf, sonst Modus mit Schloss; ohne Modus nichts */
  private renderControl(row: DeviceRowData) {
    if (!isControlled(row)) return nothing;
    const { consumer } = row;
    const mode = consumer.manual?.mode ?? consumer.mode;
    if (!this.ctx.canSwitch(consumer.id)) return this.renderLock(mode);
    return html`<voltgate-mode-buttons
      label=${this.ctx.t("view-overview.active.mode", { name: consumer.name })}
      .options=${consumerModeButtons((each) => this.ctx.t(`core.control.mode.${each}`))}
      .value=${current(mode)}
      @voltgate-change=${(e: CustomEvent<{ value: ConsumerMode }>) =>
        void this.setMode(consumer, e.detail.value)}
    ></voltgate-mode-buttons>`;
  }

  /** Schloss mit dem Modus als Text */
  private renderLock(mode: ConsumerMode) {
    return html`<span class="lock" data-testid="locked"
      ><voltgate-icon name="lock" size="14"></voltgate-icon>${this.ctx.t(
        `core.control.mode.${mode}`,
      )}</span
    >`;
  }

  /** Popup des gewählten Geräts mit seinen Live-Werten; schließt mit `voltgate-close` */
  protected renderOutlook(row: DeviceRowData | null, room: string | undefined) {
    if (!row) return nothing;
    return html`<view-overview-outlook
      .ctx=${this.ctx}
      .asset=${row.asset}
      .node=${row.node}
      .consumer=${row.consumer}
      icon=${rowIcon(row)}
      room=${room ?? ""}
      @voltgate-close=${() => (this.outlookAsset = null)}
    ></view-overview-outlook>`;
  }

  protected renderError() {
    return this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing;
  }

  /** Fehlergrenze des Schaltens: Meldung unter der Liste; der Live-Wert setzt den Schalter zurück */
  private async setMode(consumer: ConsumerStatus, mode: ConsumerMode): Promise<void> {
    try {
      this.error = "";
      await this.ctx.api(`/api/v1/consumers/${consumer.id}/mode`, {
        method: "PUT",
        body: { mode },
      });
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}
