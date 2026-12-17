// Energiefluss als SVG („flow_svg“ im Entwurf A): vier feste Knoten um einen Mittelpunkt, PV oben, Netz
// links (gestrichelt), Verbrauch rechts, Batterie unten. Werte summiert über die Knoten einer Art,
// Verbrauch als Bilanz wie in den Kennzahlen; ohne PV bzw. Batterie entfällt der Knoten.
import type { SiteLive } from "@voltgate/sdk/schema";
import { formatValue, iconParts } from "@voltgate/ui";
import { css, html, LitElement, nothing, svg } from "lit";
import { consumptionOf, hasNodes, IDLE_POWER, meanSoc, sumOf } from "./kpis.js";

export type FlowNodeId = "pv" | "grid" | "consumption" | "battery";

export interface FlowNode {
  id: FlowNodeId;
  icon: string;
  /** Farb-Token */
  tone: string;
  power: number | null;
  soc: number | null;
  /** ↑ bzw. ↓ hinter dem Wert (Netz: Einspeisung ↑, Batterie: Laden ↓) */
  arrow: "↑" | "↓" | "";
  x: number;
  y: number;
}

const WIDTH = 470;
const HEIGHT = 236;
const CENTER = { x: WIDTH / 2, y: HEIGHT / 2 };

/** Pfeil nach oben, wenn Energie vom Haus zum Knoten fließt (Einspeisung, Laden zeigt nach unten) */
function arrowOf(id: FlowNodeId, power: number | null): FlowNode["arrow"] {
  if (power === null || Math.abs(power) < IDLE_POWER) return "";
  if (id === "grid") return power < 0 ? "↑" : "↓";
  if (id === "battery") return power < 0 ? "↓" : "↑";
  return "";
}

const LAYOUT: Record<FlowNodeId, Pick<FlowNode, "icon" | "tone" | "x" | "y">> = {
  pv: { icon: "sun", tone: "pv", x: CENTER.x, y: 44 },
  grid: { icon: "grid", tone: "grid", x: 70, y: CENTER.y },
  consumption: { icon: "home", tone: "home", x: WIDTH - 70, y: CENTER.y },
  battery: { icon: "battery", tone: "battery", x: CENTER.x, y: HEIGHT - 44 },
};

function flowNode(id: FlowNodeId, power: number | null): FlowNode {
  return { id, ...LAYOUT[id], power, soc: null, arrow: arrowOf(id, power) };
}

/** Die Knoten mit Position; Netz und Verbrauch immer, PV und Batterie nur, wenn es sie gibt */
export function flowNodes(live: SiteLive): FlowNode[] {
  const nodes: FlowNode[] = [];
  if (hasNodes(live, "producer")) nodes.push(flowNode("pv", sumOf(live, "producer")));
  nodes.push(flowNode("grid", sumOf(live, "grid")));
  nodes.push(flowNode("consumption", consumptionOf(live)));
  if (hasNodes(live, "storage"))
    nodes.push({ ...flowNode("battery", sumOf(live, "storage")), soc: meanSoc(live) });
  return nodes;
}

export class FlowDiagram extends LitElement {
  static override properties = {
    live: { attribute: false },
    t: { attribute: false },
    locale: { type: String },
  };
  declare live: SiteLive | undefined;
  declare t: (key: string, params?: Record<string, string | number>) => string;
  declare locale: string;

  static override styles = css`
    svg {
      display: block;
      width: 100%;
      max-width: ${WIDTH}px;
      margin: 0 auto;
      font-family: var(--voltgate-font-family);
    }
    .label {
      fill: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-meta);
    }
    .value {
      fill: var(--voltgate-color-text);
      font-size: var(--voltgate-font-size-md);
      font-weight: var(--voltgate-font-weight-heavy);
      font-variant-numeric: tabular-nums;
    }
  `;

  constructor() {
    super();
    this.live = undefined;
    this.t = (key) => key;
    this.locale = "de";
  }

  override render() {
    if (!this.live) return nothing;
    const nodes = flowNodes(this.live);
    return html`<svg
      viewBox="0 -6 ${WIDTH} ${HEIGHT + 30}"
      role="img"
      aria-label=${this.t("view-overview.flow.title")}
    >
      ${nodes.map((node) => this.renderLine(node))}
      <circle cx=${CENTER.x} cy=${CENTER.y} r="7" fill="var(--voltgate-color-text)" />
      ${nodes.map((node) => this.renderNode(node))}
    </svg>`;
  }

  /** Linie zum Mittelpunkt; das Netz gestrichelt und dünner wie im Entwurf */
  private renderLine(node: FlowNode) {
    const grid = node.id === "grid";
    return svg`<line x1=${node.x} y1=${node.y} x2=${CENTER.x} y2=${CENTER.y}
      stroke="var(--voltgate-color-${node.tone})" stroke-width=${grid ? 2.5 : 4}
      stroke-linecap="round" stroke-dasharray=${grid ? "2 7" : "none"} />`;
  }

  private renderNode(node: FlowNode) {
    const power = node.power === null ? "" : String(Math.round(node.power));
    return svg`<g data-node=${node.id} data-power=${power} style="color: var(--voltgate-color-${node.tone})">
      <circle cx=${node.x} cy=${node.y} r="30" fill="var(--voltgate-color-surface)"
        stroke="currentColor" stroke-width="3" />
      <svg x=${node.x - 12} y=${node.y - 12} width="24" height="24" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
        >${iconParts(node.icon)}</svg>
      ${this.renderText(node)}
    </g>`;
  }

  /** Oben und unten steht der Text rechts neben dem Kreis, links und rechts darunter */
  private renderText(node: FlowNode) {
    const beside = node.x === CENTER.x;
    const x = beside ? node.x + 42 : node.x;
    const anchor = beside ? "start" : "middle";
    const [labelY, valueY] = beside ? [node.y + 5, node.y + 22] : [node.y + 48, node.y + 66];
    return svg`<text class="label" x=${x} y=${labelY} text-anchor=${anchor}>${this.label(node)}</text>
      <text class="value" x=${x} y=${valueY} text-anchor=${anchor}>${this.value(node)}</text>`;
  }

  private label(node: FlowNode): string {
    if (node.id === "battery" && node.soc !== null)
      return this.t("view-overview.flow.batterySoc", { soc: Math.round(node.soc) });
    return this.t(`view-overview.flow.${node.id}`);
  }

  private value(node: FlowNode): string {
    if (node.power === null) return "–";
    const { number, unit } = formatValue(Math.abs(node.power), "W", this.locale);
    return `${number} ${unit}${node.arrow ? ` ${node.arrow}` : ""}`;
  }
}

if (!customElements.get("view-overview-flow"))
  customElements.define("view-overview-flow", FlowDiagram);
