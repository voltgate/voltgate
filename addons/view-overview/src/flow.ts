// Energiefluss als SVG: Haus in der Mitte, Knoten der ersten Ebene ringsum, Pfeile mit Richtung
// und Stärke (Vorzeichen laut docs/capabilities.md), Werte mit Einheit
import type { LiveNode, SiteLive } from "@voltgate/sdk/schema";
import { formatValue } from "@voltgate/ui";
import { css, html, LitElement, nothing, svg } from "lit";

export type Direction = "in" | "out" | "none";

export interface FlowItem extends LiveNode {
  /** `in`: Energie fließt zum Haus, `out`: vom Haus weg */
  direction: Direction;
  width: number;
  x: number;
  y: number;
}

const HUB = { x: 180, y: 150 };
/** Unter 1 W kein Pfeil */
const MIN_POWER = 1;

/** Netz, PV und Batterie liefern bei positiver Leistung ans Haus; Verbraucher nehmen ab */
export function directionOf(node: Pick<LiveNode, "type" | "power">): Direction {
  const power = node.power;
  if (power === null || Math.abs(power) < MIN_POWER) return "none";
  const supplies = node.type === "grid" || node.type === "producer" || node.type === "storage";
  return supplies === power > 0 ? "in" : "out";
}

/** Netz unten, Erzeuger oben, Speicher links, alles andere rechts */
function sideOf(node: LiveNode): "top" | "bottom" | "left" | "right" {
  if (node.type === "grid") return "bottom";
  if (node.type === "producer") return "top";
  return node.type === "storage" ? "left" : "right";
}

const SIDES = {
  top: (t: number) => ({ x: 60 + 240 * t, y: 40 }),
  bottom: (t: number) => ({ x: 60 + 240 * t, y: 262 }),
  left: (t: number) => ({ x: 46, y: 70 + 160 * t }),
  right: (t: number) => ({ x: 314, y: 70 + 160 * t }),
};

/** Netz und seine Kinder mit Position, Richtung und Linienstärke (relativ zur größten Leistung) */
export function flowItems(live: SiteLive): FlowItem[] {
  const grid = live.nodes.find((node) => node.type === "grid");
  if (!grid) return [];
  const nodes = [grid, ...live.nodes.filter((node) => node.parent === grid.id)];
  const max = Math.max(1000, ...nodes.map((node) => Math.abs(node.power ?? 0)));
  return nodes.map((node) => {
    const side = sideOf(node);
    const group = nodes.filter((each) => sideOf(each) === side);
    const index = group.indexOf(node);
    const position = SIDES[side](group.length === 1 ? 0.5 : index / (group.length - 1));
    const width = 1.5 + 6 * Math.min(Math.abs(node.power ?? 0) / max, 1);
    return { ...node, direction: directionOf(node), width, ...position };
  });
}

const COLOR: Record<LiveNode["type"], string> = {
  grid: "grid",
  producer: "pv",
  storage: "battery",
  consumer: "consumer",
  measurement: "consumer",
  circuit: "consumer",
};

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
      width: 100%;
      max-width: 520px;
      display: block;
      margin: 0 auto;
      font-family: var(--voltgate-font-family);
    }
    text {
      fill: var(--voltgate-color-text);
      font-size: 11px;
      text-anchor: middle;
    }
    text.value {
      font-weight: 600;
    }
    text.muted {
      fill: var(--voltgate-color-muted);
    }
  `;

  constructor() {
    super();
    this.live = undefined;
    this.t = (key) => key;
    this.locale = "de";
  }

  override render() {
    const live = this.live;
    if (!live) return nothing;
    return html`<svg viewBox="0 0 360 300" role="img" aria-label=${this.t("view-overview.flow")}>
      ${flowItems(live).map((item) => this.renderItem(item))} ${this.renderHub(live.home)}
    </svg>`;
  }

  private renderHub(home: number | null) {
    return svg`<g data-node="home" data-power=${home ?? ""} style="color: var(--voltgate-color-home)">
      <circle cx=${HUB.x} cy=${HUB.y} r="30" fill="var(--voltgate-color-surface)" stroke="currentColor" stroke-width="3" />
      <text x=${HUB.x} y=${HUB.y - 2} class="value">${this.format(home)}</text>
      <text x=${HUB.x} y=${HUB.y + 13} class="muted">${this.t("view-overview.home")}</text>
    </g>`;
  }

  private renderItem(item: FlowItem) {
    const color = `color: var(--voltgate-color-${COLOR[item.type]})`;
    return svg`<g data-node=${item.id} data-direction=${item.direction} data-power=${item.power ?? ""} style=${color}>
      <line x1=${item.x} y1=${item.y} x2=${HUB.x} y2=${HUB.y} stroke="currentColor"
        stroke-width=${item.width} stroke-opacity=${item.direction === "none" ? 0.3 : 0.9} />
      ${item.direction === "none" ? nothing : this.renderArrow(item)}
      <circle cx=${item.x} cy=${item.y} r="24" fill="var(--voltgate-color-surface)" stroke="currentColor" stroke-width="2" />
      <text x=${item.x} y=${item.y + 4} class="value">${this.format(item.power)}</text>
      <text x=${item.x} y=${item.y + 38}>${item.name}</text>
      ${this.renderSoc(item)}
    </g>`;
  }

  /** Dreieck in der Mitte der Linie, zeigt zum Haus (`in`) oder weg (`out`) */
  private renderArrow(item: FlowItem) {
    const [fromX, fromY, toX, toY] =
      item.direction === "in" ? [item.x, item.y, HUB.x, HUB.y] : [HUB.x, HUB.y, item.x, item.y];
    const angle = (Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI;
    const midX = (fromX + toX) / 2;
    const midY = (fromY + toY) / 2;
    return svg`<polygon class="arrow" points="-7,-6 7,0 -7,6" fill="currentColor"
      transform="translate(${midX} ${midY}) rotate(${angle})" />`;
  }

  private renderSoc(item: FlowItem) {
    if (item.soc === null || item.soc === undefined) return nothing;
    const soc = Math.round(item.soc);
    return svg`<text x=${item.x} y=${item.y + 51} class="muted">${this.t("view-overview.soc", { soc })}</text>`;
  }

  private format(power: number | null): string {
    const { number, unit } = formatValue(power, "W", this.locale);
    return power === null ? number : `${number} ${unit}`;
  }
}

if (!customElements.get("view-overview-flow"))
  customElements.define("view-overview-flow", FlowDiagram);
