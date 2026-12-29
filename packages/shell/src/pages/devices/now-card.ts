// Statusleiste im Gerätedetail (Entwurf F, über die ganze Breite): eine flache Zeile mit der Leistung
// groß, „Heute“ klein, bei Wallboxen dem Fahrzeugstatus, der Pille und beim Verbraucher rechts dem
// Modus (ab `control` und mit Erlaubnis); darunter in kleiner Schrift Begründung (nicht, wenn sie
// dasselbe sagt wie der Fahrzeugstatus), Vorgabe einer Strategie und Handschaltung mit „Jetzt
// Smart“, ohne Erlaubnis „Nur Messen“. Speicher mit Ladestand und Batteriemodus, Netz mit Bezug und
// Einspeisung, Dienste mit ihren Werten.
import type {
  Asset,
  BatteryMode,
  CapabilityDef,
  ConsumerMode,
  ConsumerStatus,
  DatapointEntry,
  LiveNode,
} from "@voltgate/sdk/schema";
import { formatValue } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { directiveText, manualText, reasonText } from "./consumer-model.js";
import { renderControlOf } from "./device-groups.js";
import type { Pill, Today } from "./device-model.js";
import { datapointDef, entryTemplate, shownEntries } from "./device-view.js";
import { controlOf } from "./list-model.js";
import { vehicleText } from "./outlook-model.js";
import { canSwitchAsset, currentSession } from "../../access.js";

function energy(wh: number): string {
  const value = formatValue(wh, "Wh", store.i18n.locale);
  return `${value.number} ${value.unit}`;
}

function power(w: number | null | undefined): string {
  const value = formatValue(w ?? null, "W", store.i18n.locale);
  return `${value.number} ${value.unit}`;
}

export class NowCard extends LitElement {
  static override properties = {
    asset: { attribute: false },
    consumer: { attribute: false },
    node: { attribute: false },
    today: { attribute: false },
    batteryMode: { attribute: false },
    entries: { attribute: false },
    capabilities: { attribute: false },
    pill: { attribute: false },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .now {
        display: grid;
        gap: var(--voltgate-space-1-5);
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2) var(--voltgate-space-5);
      }
      .power {
        font-size: 18px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .figure {
        font-size: var(--voltgate-font-size-sm);
        font-variant-numeric: tabular-nums;
      }
      .figure .hint {
        margin-right: var(--voltgate-space-1);
      }
      .vehicle {
        font-size: var(--voltgate-font-size-sm);
      }
      .bar .mode {
        margin-left: auto;
      }
      .sub {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-1) var(--voltgate-space-2);
        margin: 0;
        font-size: var(--voltgate-font-size-sm);
        color: var(--voltgate-color-muted);
      }
      .sub b {
        color: var(--voltgate-color-text);
      }
    `,
  ];
  declare asset: Asset;
  declare consumer: ConsumerStatus | undefined;
  declare node: LiveNode | undefined;
  declare today: Today;
  declare batteryMode: BatteryMode | null;
  declare entries: DatapointEntry[];
  declare capabilities: CapabilityDef[];
  /** Pille aus Modus und Zustand (`pillOf`); `null` ohne */
  declare pill: Pill | null;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, {
      today: null,
      batteryMode: null,
      entries: [],
      capabilities: [],
      pill: null,
      error: "",
    });
  }

  override render() {
    const service = this.asset.function === "service";
    return html`<voltgate-card data-testid="now">
      <div class="now">
        ${service ? this.renderValues() : this.renderBar()}
        ${this.asset.function === "consumer" ? this.renderConsumer() : nothing}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>
    </voltgate-card>`;
  }

  /** Leistung, Kennzahlen, Fahrzeugstatus und Pille; rechts der Modus-Schalter */
  private renderBar() {
    return html`<div class="bar">
      <span class="power" data-testid="power">${power(this.node?.power)}</span>
      ${this.renderFigures()} ${this.renderVehicle()}
      ${
        this.pill
          ? html`<voltgate-badge variant=${this.pill.variant} data-testid="pill"
              >${this.pill.text}</voltgate-badge
            >`
          : nothing
      }
      ${this.renderMode()}
    </div>`;
  }

  /** Weitere Kennzahlen klein mit Bezeichnung, z. B. „Heute 27,3 kWh“ */
  private renderFigures() {
    const figures: string[][] = [];
    const today = this.today;
    if (today?.kind === "energy") figures.push([t("shell.devices.now.today"), energy(today.wh)]);
    if (today?.kind === "grid")
      figures.push(
        [t("shell.devices.now.import"), energy(today.import)],
        [t("shell.devices.now.export"), energy(today.export)],
      );
    if (this.asset.function === "storage") figures.push(...this.storageFigures());
    return figures.map(
      ([label, value]) =>
        html`<span class="figure"><span class="hint">${label}</span>${value}</span>`,
    );
  }

  /** Wallbox: Status des Fahrzeugs aus `charger@1.status` */
  private renderVehicle() {
    const text = this.vehicle();
    if (text === null) return nothing;
    return html`<span class="vehicle" data-testid="vehicle">${text}</span>`;
  }

  private vehicle(): string | null {
    const status = this.entries.find((e) => e.capability === "charger@1" && e.key === "status");
    return vehicleText(status?.value, t);
  }

  private storageFigures(): string[][] {
    const soc = this.node?.soc;
    const figures = [
      [t("shell.devices.now.soc"), typeof soc === "number" ? `${Math.round(soc)} %` : "–"],
    ];
    const mode = this.batteryMode ?? "normal";
    figures.push([t("shell.devices.now.batteryMode"), t(`core.value.mode.${mode}`)]);
    return figures;
  }

  private renderMode() {
    const consumer = this.consumer;
    if (this.asset.function !== "consumer" || !consumer) return nothing;
    const control = controlOf(this.asset, consumer, currentSession(), []);
    if (control.kind === "measure") return nothing;
    return html`<div class="mode">
      ${renderControlOf(control, false, (mode) => void this.setMode(mode), this.asset.name)}
    </div>`;
  }

  /** Begründung, Vorgabe und Handschaltung; ohne Erlaubnis „Nur Messen“ */
  private renderConsumer() {
    const consumer = this.consumer;
    if (!this.asset.switchable || !consumer || consumer.kind === "meter")
      return html`<p class="sub" data-testid="measure-only">
        <b>${t("shell.devices.now.measureTitle")}</b>${t("shell.devices.now.measureText")}
      </p>`;
    const directive = directiveText(consumer, t, store.i18n.locale);
    return html`${this.renderReason(consumer)}
    ${directive ? html`<p class="sub" data-testid="directive">${directive}</p>` : nothing}
    ${this.renderManual(consumer)}`;
  }

  /** Begründung der Regelung; entfällt ohne Begründung und wenn sie nur den Fahrzeugstatus wiederholt */
  private renderReason(consumer: ConsumerStatus) {
    if (!consumer.reason) return nothing;
    const reason = reasonText(consumer, t);
    if (reason === this.vehicle()) return nothing;
    return html`<p class="sub" data-testid="reason">${reason}</p>`;
  }

  private renderManual(consumer: ConsumerStatus) {
    const text = manualText(consumer, t, store.i18n.locale);
    if (text === null) return nothing;
    return html`<p class="sub" data-testid="manual">
      <span>${text}</span>
      ${
        canSwitchAsset(this.asset)
          ? html`<voltgate-button size="sm" @click=${() => void this.setMode("smart")}
              >${t("shell.devices.now.toSmart")}</voltgate-button
            >`
          : nothing
      }
    </p>`;
  }

  /** Dienste: alle Werte der Verbindung mit Beschriftung */
  private renderValues() {
    if (this.entries.length === 0)
      return html`<p class="hint">${t("shell.devices.now.noValues")}</p>`;
    return html`<dl class="dl">
      ${shownEntries(this.entries).map((entry) => {
        const def = datapointDef(this.capabilities, entry);
        return html`<dt>${def ? t(def.label) : entry.key}</dt>
          <dd>${entryTemplate(this.entries, entry, def)}</dd>`;
      })}
    </dl>`;
  }

  private setMode(mode: ConsumerMode): Promise<void> {
    return guarded(this, async () => {
      await api(`/api/v1/consumers/${this.asset.id}/mode`, { method: "PUT", body: { mode } });
    });
  }
}

customElements.define("voltgate-now-card", NowCard);
