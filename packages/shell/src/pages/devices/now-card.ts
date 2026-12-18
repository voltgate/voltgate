// Karte „Jetzt“ im Gerätedetail: Leistung und „Heute“, beim Verbraucher Modus-Schalter (ab `control`
// und mit Erlaubnis), Begründung, Vorgabe einer Strategie und Handschaltung mit „Jetzt Smart“; ohne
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
import type { Today } from "./device-model.js";
import { datapointDef, valueTemplate } from "./device-view.js";
import { controlOf } from "./list-model.js";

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
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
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
      .figures .mode {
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
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, {
      today: null,
      batteryMode: null,
      entries: [],
      capabilities: [],
      error: "",
    });
  }

  override render() {
    const service = this.asset.function === "service";
    return html`<voltgate-card heading=${t("shell.devices.now.title")} data-testid="now">
      <div class="stack">
        ${service ? this.renderValues() : html`<div class="figures">${this.renderFigures()}</div>`}
        ${this.asset.function === "consumer" ? this.renderConsumer() : nothing}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>
    </voltgate-card>`;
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
    return html`${figures.map(
      ([label, value]) =>
        html`<div class="figure"><span class="hint">${label}</span><b>${value}</b></div>`,
    )}
    ${this.renderMode()}`;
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
    const control = controlOf(this.asset, consumer, store.info?.session.scope ?? null, []);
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
    const scope = store.info?.session.scope ?? null;
    const canSwitch = scope === "control" || scope === "admin";
    return html`<p class="manual" data-testid="manual">
      <span>${text}</span>
      ${
        canSwitch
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
      ${this.entries.map((entry) => {
        const def = datapointDef(this.capabilities, entry);
        return html`<dt>${def ? t(def.label) : entry.key}</dt>
          <dd>${valueTemplate(entry, def)}</dd>`;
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
