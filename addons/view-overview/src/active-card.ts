// Karte „Aktiv“ der Übersicht: geregelte Verbraucher mit Begründung, Leistung und Modus; ohne Stufe
// `control` nur der Modus mit Schloss. Darunter „Außerdem an“ mit den größten übrigen Messpunkten.
import type { ConsumerMode, ConsumerStatus, SiteLive } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewContext } from "@voltgate/sdk/view";
import type { ModeOption } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { live as current } from "lit/directives/live.js";
import { powerText } from "./format.js";
import { IDLE_POWER, isMetered } from "./kpis.js";

const MODES: readonly ConsumerMode[] = ["off", "smart", "on"];
const TONES: Record<ConsumerMode, ModeOption["tone"]> = {
  off: "neutral",
  smart: "info",
  on: "success",
};

/** Geregelte Verbraucher nach Priorität (Zähler ohne Schalter stehen unter „Außerdem an“) */
export function controlledConsumers(consumers: readonly ConsumerStatus[]): ConsumerStatus[] {
  return consumers.filter((each) => each.kind !== "meter").sort((a, b) => a.priority - b.priority);
}

/** Die größten Messpunkte (auch Kreise mit Zähler) und ungeregelten Verbraucher, absteigend */
export function othersOn(live: SiteLive | undefined, controlled: readonly string[], limit: number) {
  return (live?.nodes ?? [])
    .filter((node) => isMetered(node) || node.type === "consumer")
    .filter((node) => !controlled.includes(node.id) && (node.power ?? 0) >= IDLE_POWER)
    .sort((a, b) => (b.power ?? 0) - (a.power ?? 0))
    .slice(0, limit);
}

export class ActiveCard extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    consumers: { attribute: false },
    live: { attribute: false },
    canControl: { type: Boolean },
    compact: { type: Boolean },
    error: { state: true },
  };
  declare ctx: ViewContext;
  declare consumers: readonly ConsumerStatus[];
  declare live: SiteLive | undefined;
  /** Stufe `control` oder `admin`: Modus schalten */
  declare canControl: boolean;
  /** Schmale Ansicht: Modus als Pille */
  declare compact: boolean;
  declare error: string;

  static override styles = css`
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
    .error {
      color: var(--voltgate-color-danger);
    }
  `;

  constructor() {
    super();
    this.consumers = [];
    this.live = undefined;
    this.canControl = false;
    this.compact = false;
    this.error = "";
  }

  override render() {
    const { t } = this.ctx;
    const controlled = controlledConsumers(this.consumers);
    return html`<voltgate-card heading=${t("view-overview.active.title")} data-testid="active">
      <voltgate-button
        slot="actions"
        variant="link"
        size="sm"
        @click=${() => this.ctx.navigate("/devices")}
        >${t("view-overview.active.all")}</voltgate-button
      >
      ${controlled.length === 0 ? html`<p>${t("view-overview.active.empty")}</p>` : nothing}
      ${controlled.map((consumer) => this.renderRow(consumer))} ${this.renderOthers(controlled)}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderRow(consumer: ConsumerStatus) {
    const { t } = this.ctx;
    return html`<voltgate-device-row
      data-consumer=${consumer.id}
      fn="consumer"
      icon=${consumer.kind === "charger" ? "car" : "plug"}
      name=${consumer.name}
      status=${consumer.reason ? t(consumer.reason.key, consumer.reason.params) : "–"}
      power=${consumer.power === null ? "–" : powerText(consumer.power, this.ctx.locale())}
      >${this.renderControl(consumer)}</voltgate-device-row
    >`;
  }

  /** Modus-Schalter bzw. ohne Stufe `control` der Modus mit Schloss */
  private renderControl(consumer: ConsumerStatus) {
    const { t } = this.ctx;
    if (!this.canControl) {
      return html`<span slot="control" class="lock" data-testid="locked"
        ><voltgate-icon name="lock" size="14"></voltgate-icon>${t(
          `core.control.mode.${consumer.mode}`,
        )}</span
      >`;
    }
    return html`<voltgate-mode-switch
      slot="control"
      size="sm"
      ?compact=${this.compact}
      label=${t("view-overview.active.mode", { name: consumer.name })}
      .options=${this.modeOptions()}
      .value=${current(consumer.mode)}
      @voltgate-change=${(e: CustomEvent<{ value: ConsumerMode }>) =>
        void this.setMode(consumer, e.detail.value)}
    ></voltgate-mode-switch>`;
  }

  private modeOptions(): ModeOption[] {
    const { t } = this.ctx;
    return MODES.map((mode) => ({
      value: mode,
      label: t(`core.control.mode.${mode}`),
      tone: TONES[mode],
    }));
  }

  /** „Außerdem an: Trockner 640 W · Handtuchheizung 120 W“ */
  private renderOthers(controlled: readonly ConsumerStatus[]) {
    const ids = controlled.map((consumer) => consumer.id);
    const others = othersOn(this.live, ids, this.compact ? 2 : 3);
    if (others.length === 0) return nothing;
    const locale = this.ctx.locale();
    const list = others.map((node) => `${node.name} ${powerText(node.power ?? 0, locale)}`);
    return html`<div class="note" data-testid="others">
      <voltgate-icon name="bolt" size="15"></voltgate-icon>
      <span>${this.ctx.t("view-overview.active.others", { list: list.join(" · ") })}</span>
    </div>`;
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

if (!customElements.get("view-overview-active"))
  customElements.define("view-overview-active", ActiveCard);
