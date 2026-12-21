// Zeilen der Karte „Favoriten & Aktiv“: Gerät mit Icon und Status, davor rechts die Steuerung in einer
// Spalte fester Breite, ganz rechts die Leistung. Geregelte Verbraucher mit Modus-Schalter nach
// `ctx.canSwitch`, sonst Modus mit Schloss; Geräte ohne Modus ohne Steuerung. Fehler beim Schalten
// erscheinen über der Liste. Beim Anordnen lassen sich die Zeilen oben (`sortable`) mit der Maus ziehen.
import type { Asset, ConsumerMode, ConsumerStatus } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import type { ModeOption } from "@voltgate/ui";
import { css, html, LitElement, nothing, type CSSResultGroup } from "lit";
import { live as current } from "lit/directives/live.js";
import type { DeviceRowData } from "./favorites-model.js";
import { ROW_HEIGHT } from "./fit.js";
import { percentText, powerText } from "./format.js";

const MODES: readonly ConsumerMode[] = ["off", "smart", "on"];
const TONES: Record<ConsumerMode, ModeOption["tone"]> = {
  off: "neutral",
  smart: "info",
  on: "success",
};
const ICONS: Record<Asset["function"], string> = {
  grid: "grid",
  producer: "sun",
  storage: "battery",
  consumer: "plug",
  measurement: "gauge",
  service: "tag",
};

/** Abweichungen einer Zeile: Status, ziehbar beim Anordnen */
export interface RowOptions {
  status?: string;
  sortable?: boolean;
}

/** Icon der Zeile: eigenes Icon des Geräts, sonst nach Funktion; Wallboxen mit Auto */
export function rowIcon({ asset, consumer }: DeviceRowData): string {
  if (asset.icon) return asset.icon;
  return consumer?.kind === "charger" ? "car" : ICONS[asset.function];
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
  }
  /* Schalter untereinander, auch wenn eine Zeile keinen hat */
  .control {
    display: flex;
    width: 8.5rem;
  }
  :host([compact]) .control {
    width: auto;
  }
  .lock {
    display: inline-flex;
    align-items: center;
    gap: var(--voltgate-space-1);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .note {
    display: flex;
    gap: var(--voltgate-space-2);
    align-items: flex-start;
    margin-top: var(--voltgate-space-2);
    padding: var(--voltgate-space-2) var(--voltgate-space-3);
    border-radius: var(--voltgate-radius-control);
    background: var(--voltgate-color-note-bg);
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-label);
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
  };
  static override styles: CSSResultGroup = ROW_STYLES;
  declare ctx: ViewContext;
  /** Schmale Ansicht: Modus als Pille */
  declare compact: boolean;
  /** Zeilen oben lassen sich ziehen */
  declare arranging: boolean;
  declare error: string;

  constructor() {
    super();
    this.compact = false;
    this.arranging = false;
    this.error = "";
  }

  /**
   * Zeile mit Status (Standard: Begründung bzw. Ladestand), Steuerung im Slot `control` und Leistung
   * rechts; `sortable` = Zeile der Gruppe `devices`
   */
  protected renderRow(row: DeviceRowData, options: RowOptions = {}) {
    const { status = this.statusOf(row), sortable = false } = options;
    const { asset, consumer } = row;
    return html`<voltgate-device-row
      data-asset=${asset.id}
      data-consumer=${consumer?.id ?? nothing}
      data-sort-group=${sortable ? "devices" : nothing}
      data-sort-key=${sortable ? asset.id : nothing}
      draggable=${sortable && this.arranging ? "true" : nothing}
      fn=${asset.function}
      icon=${rowIcon(row)}
      name=${asset.name}
      status=${status}
      power=${this.powerOf(row)}
      ><span slot="control" class="control">${this.renderControl(row)}</span></voltgate-device-row
    >`;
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
    if (!this.ctx.canSwitch(consumer.id)) return this.renderLock(consumer.mode);
    return html`<voltgate-mode-switch
      size="sm"
      ?compact=${this.compact}
      label=${this.ctx.t("view-overview.active.mode", { name: consumer.name })}
      .options=${this.modeOptions()}
      .value=${current(consumer.mode)}
      @voltgate-change=${(e: CustomEvent<{ value: ConsumerMode }>) =>
        void this.setMode(consumer, e.detail.value)}
    ></voltgate-mode-switch>`;
  }

  /** Schloss mit dem Modus als Text */
  private renderLock(mode: ConsumerMode) {
    return html`<span class="lock" data-testid="locked"
      ><voltgate-icon name="lock" size="14"></voltgate-icon>${this.ctx.t(
        `core.control.mode.${mode}`,
      )}</span
    >`;
  }

  protected renderError() {
    return this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing;
  }

  private modeOptions(): ModeOption[] {
    const { t } = this.ctx;
    return MODES.map((mode) => ({
      value: mode,
      label: t(`core.control.mode.${mode}`),
      tone: TONES[mode],
    }));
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
