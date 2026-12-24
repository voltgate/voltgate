// Statusleiste im Gerätedetail (über beiden Spalten): Leistung und „Heute“, bei Wallboxen der
// Fahrzeugstatus, die Pille und beim Verbraucher rechts der Modus-Schalter (ab `control` und mit
// Erlaubnis); darunter Begründung, Vorgabe einer Strategie und Handschaltung mit „Jetzt Smart“, ohne
// Erlaubnis der Hinweis „Nur Messen“. Speicher mit Ladestand und Batteriemodus, Netz mit Bezug und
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
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-3) 22px;
      }
      .figures {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 22px;
      }
      .figure b {
        display: block;
        font-size: 26px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .bar .mode {
        margin-left: auto;
      }
      .manual {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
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
      <div class="stack">
        ${service ? this.renderValues() : this.renderBar()}
        ${this.asset.function === "consumer" ? this.renderConsumer() : nothing}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>
    </voltgate-card>`;
  }

  /** Kennzahlen, Fahrzeugstatus und Pille; rechts der Modus-Schalter */
  private renderBar() {
    return html`<div class="bar">
      <div class="figures">${this.renderFigures()} ${this.renderVehicle()}</div>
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

  private renderFigures() {
    const figures = [[t("shell.devices.now.power"), power(this.node?.power)]];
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
        html`<div class="figure"><span class="hint">${label}</span><b>${value}</b></div>`,
    );
  }

  /** Wallbox: Status des Fahrzeugs aus `charger@1.status` */
  private renderVehicle() {
    const status = this.entries.find((e) => e.capability === "charger@1" && e.key === "status");
    const text = vehicleText(status?.value, t);
    if (text === null) return nothing;
    return html`<span class="hint" data-testid="vehicle">${text}</span>`;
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
      return html`<voltgate-lock-note heading=${t("shell.devices.now.measureTitle")}
        >${t("shell.devices.now.measureText")}</voltgate-lock-note
      >`;
    const directive = directiveText(consumer, t, store.i18n.locale);
    return html`<p class="note" data-testid="reason">
        <voltgate-icon name="info" size="16"></voltgate-icon><span>${reasonText(consumer, t)}</span>
      </p>
      ${directive ? html`<p class="hint" data-testid="directive">${directive}</p>` : nothing}
      ${this.renderManual(consumer)}`;
  }

  private renderManual(consumer: ConsumerStatus) {
    const text = manualText(consumer, t, store.i18n.locale);
    if (text === null) return nothing;
    return html`<p class="manual" data-testid="manual">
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
