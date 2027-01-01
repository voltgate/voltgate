// Inhalt des Popups für die Hausbatterie. Mit Plan: eine Überschrift, was als Nächstes passiert,
// Hinweise, die Kurve des geplanten Ladestands (`outlook-plan.ts`) und vier Werte. Ohne Kurve: der
// aktuelle Ladestand (`outlook-level.ts`) und die Zeitleisten der Strategien bzw. warum es keinen Plan
// gibt. Ohne Schaltfunktion nur der Ladestand und, im Slot, der Hinweis mit Schloss. Texte und Zahlen
// aus `outlook-storage-model.ts`.
import type { AssetOutlook, LiveNode, Reason } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";
import "./outlook-level.js";
import type { TextEnv } from "./outlook-model.js";
import "./outlook-plan.js";
import {
  headlineOf,
  hintsOf,
  planOf,
  selfText,
  valuesOf,
  type StoragePlan,
} from "./outlook-storage-model.js";
import { sectionStyles, strategySection } from "./outlook-strategy.js";

export class OutlookStorage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    outlook: { attribute: false },
    pause: { attribute: false },
    node: { attribute: false },
    device: { attribute: false },
    frozen: { type: Boolean },
  };
  declare ctx: ViewContext;
  declare outlook: AssetOutlook;
  /** Grund, warum die Regelung pausiert, sonst `null` */
  declare pause: Reason | null;
  /** Live-Werte des Speichers */
  declare node: LiveNode | undefined;
  /** Verbindung des Speichers, für die Zeit des letzten Ladestands */
  declare device: string | null;
  /** Letzter Stand nach einem Fehler: die Kurve ist nicht ablesbar */
  declare frozen: boolean;

  static override styles = [
    sectionStyles,
    css`
      :host {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--voltgate-space-4);
        color: var(--voltgate-color-text);
      }
      p,
      h3 {
        margin-top: 0;
        margin-bottom: 0;
      }
      .headline {
        font-size: var(--voltgate-font-size-lg);
        font-weight: var(--voltgate-font-weight-bold);
        line-height: 1.35;
        text-wrap: pretty;
      }
      .self {
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-meta);
      }
      section p {
        margin: var(--voltgate-space-1) 0 var(--voltgate-space-2);
      }
      dl {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--voltgate-space-2);
        margin: 0;
      }
      dl div {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
      }
      dt {
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-hint);
      }
      dd {
        margin: 0;
        font-size: var(--voltgate-font-size-card-title);
        font-weight: var(--voltgate-font-weight-bold);
        font-variant-numeric: tabular-nums;
      }
    `,
  ];

  constructor() {
    super();
    this.pause = null;
    this.device = null;
    this.frozen = false;
  }

  override render() {
    const allowed = this.outlook.switching === "allowed";
    const plan = allowed ? planOf(this.outlook) : null;
    return html`${allowed ? this.renderHeadline() : nothing}
      ${plan ? this.renderPlan(plan) : this.renderLevel(allowed)}<slot></slot>`;
  }

  private renderHeadline() {
    // „43 %“ bricht nicht um
    const headline = headlineOf(this.outlook, this.pause, this.env()).replaceAll(" %", "\u00a0%");
    return html`<p class="headline" data-testid="outlook-headline">${headline}</p>`;
  }

  private renderPlan(plan: StoragePlan) {
    return html`${hintsOf(this.outlook, this.pause, this.env()).map(
        ({ id, text }) =>
          html`<voltgate-banner data-testid="outlook-note" data-hint=${id}>
            <voltgate-icon slot="icon" name="info" size="16"></voltgate-icon>${text}
          </voltgate-banner>`,
      )}
      <view-overview-outlook-plan
        .ctx=${this.ctx}
        .outlook=${this.outlook}
        .plan=${plan}
        .frozen=${this.frozen}
      ></view-overview-outlook-plan>
      ${this.renderValues(plan)}`;
  }

  private renderValues(plan: StoragePlan) {
    return html`<dl data-testid="outlook-values">
      ${valuesOf(plan, this.outlook, this.env()).map(
        ({ id, label, value }) =>
          html`<div data-value=${id}>
            <dt>${label}</dt>
            <dd>${value}</dd>
          </div>`,
      )}
    </dl>`;
  }

  /** Ohne Kurve: aktueller Ladestand, darunter die Zeitleisten bzw. der Satz ohne Plan */
  private renderLevel(allowed: boolean) {
    const { outlook } = this;
    const text = allowed ? selfText(outlook, this.pause, this.ctx.t) : null;
    const planned = outlook.strategies.filter((strategy) => strategy.slots.length > 0);
    return html`<view-overview-outlook-level
        .ctx=${this.ctx}
        .node=${this.node}
        .device=${this.device}
        .now=${outlook.from}
      ></view-overview-outlook-level>
      ${text ? html`<p class="self" data-testid="outlook-self">${text}</p>` : nothing}
      ${allowed ? planned.map((each) => strategySection(outlook, each, this.env())) : nothing}`;
  }

  private env(): TextEnv {
    return { t: this.ctx.t, locale: this.ctx.locale(), timezone: this.ctx.timezone() };
  }
}

if (!customElements.get("view-overview-outlook-storage"))
  customElements.define("view-overview-outlook-storage", OutlookStorage);
