// Ladestand im Popup der Hausbatterie, wenn keine Strategie eine Kurve liefert: große Zahl, was die
// Batterie gerade tut, und ein Balken; ein veralteter Wert gedämpft mit „zuletzt um …“
import type { LiveNode } from "@voltgate/sdk/schema";
import { LiveController, mergeDatapoints, type ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement } from "lit";
import type { Datapoints } from "./datapoints.js";
import { levelOf } from "./outlook-level-model.js";

export class OutlookLevel extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    node: { attribute: false },
    device: { attribute: false },
    now: { attribute: false },
  };
  declare ctx: ViewContext;
  declare node: LiveNode | undefined;
  /** Verbindung des Speichers */
  declare device: string | null;
  /** Zeit der Anlage */
  declare now: number;
  private readonly datapoints = new LiveController<Datapoints>(this, {
    ...{ topic: "datapoints", filter: { capability: "battery@1" } },
    ctx: () => this.ctx,
    reduce: mergeDatapoints,
  });

  static override styles = css`
    :host {
      display: block;
    }
    .value {
      display: flex;
      align-items: baseline;
      gap: var(--voltgate-space-2);
      margin-bottom: var(--voltgate-space-2);
    }
    b {
      font-size: 2rem;
      font-weight: var(--voltgate-font-weight-heavy);
      font-variant-numeric: tabular-nums;
      line-height: 1.1;
    }
    .value span {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-meta);
    }
    .bar {
      height: 10px;
      overflow: hidden;
      border-radius: 5px;
      background: var(--voltgate-color-neutral-subtle);
    }
    .bar div {
      height: 100%;
      background: var(--voltgate-color-battery);
    }
    .stale b {
      color: var(--voltgate-color-muted);
    }
    .stale .bar div {
      background: var(--voltgate-color-control-off);
    }
  `;

  override render() {
    const { ctx, node, device, now } = this;
    const env = { t: ctx.t, locale: ctx.locale(), timezone: ctx.timezone() };
    const level = levelOf({ node, device, datapoints: this.datapoints.value, now }, env);
    const name = ctx.t("view-overview.outlook.storage.level.label", { soc: level.text });
    return html`<div class=${level.stale ? "stale" : ""} data-testid="outlook-level">
      <div class="value"><b>${level.text}</b> <span>${level.state}</span></div>
      <div class="bar" role="img" aria-label=${name}>
        <div style="width: ${level.value ?? 0}%"></div>
      </div>
    </div>`;
  }
}

if (!customElements.get("view-overview-outlook-level"))
  customElements.define("view-overview-outlook-level", OutlookLevel);
