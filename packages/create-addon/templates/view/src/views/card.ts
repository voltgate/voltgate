// Karte für die Übersicht (Slot `dashboard.card`): Netz, PV und Haus aus `site.live`.
// lit, `@voltgate/ui` und `@voltgate/sdk/view` stellt die Shell über ihre Import Map bereit.
import type { LiveNode, SiteLive } from "@voltgate/sdk/schema";
import { LiveController, type ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";

/** Namensraum der Texte und Präfix der Elemente */
const NS = "__ID__";

/** Summe der Leistung aller Knoten einer Art in W (null ohne Messwert) */
export function powerOf(nodes: readonly LiveNode[], type: LiveNode["type"]): number | null {
  const values = nodes.filter((node) => node.type === type && node.power !== null);
  return values.length === 0 ? null : values.reduce((sum, node) => sum + (node.power ?? 0), 0);
}

export class __CLASS__Card extends LitElement {
  static override properties = { ctx: { attribute: false } };
  static override styles = css`
    dl {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: var(--voltgate-space-1) var(--voltgate-space-3);
      margin: 0;
    }
    dd {
      margin: 0;
      text-align: end;
      font-variant-numeric: tabular-nums;
    }
  `;
  declare ctx: ViewContext;
  private readonly live = new LiveController<SiteLive>(this, {
    topic: "site.live",
    ctx: () => this.ctx,
  });

  override render() {
    const site = this.live.value;
    if (!site) return nothing;
    return html`<voltgate-card heading=${this.ctx.t(`${NS}.card.title`)}>
      <dl>
        ${this.row("grid", powerOf(site.nodes, "grid"))}
        ${this.row("pv", powerOf(site.nodes, "producer"))} ${this.row("home", site.home)}
      </dl>
    </voltgate-card>`;
  }

  private row(key: string, watts: number | null) {
    const value = watts === null ? "–" : `${Math.round(watts).toLocaleString(this.ctx.locale())} W`;
    return html`<dt>${this.ctx.t(`${NS}.card.${key}`)}</dt>
      <dd data-testid="${NS}-${key}">${value}</dd>`;
  }
}

customElements.define(`${NS}-card`, __CLASS__Card);
