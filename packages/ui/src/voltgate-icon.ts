// Strich-Icon im 24er-Raster (Farbe `currentColor`); unbekannte Namen zeichnen einen Punkt wie im Entwurf.
// `spin` dreht es gleichmäßig (z. B. `refresh` für „läuft“), bei reduzierter Bewegung steht es still;
// jede volle Umdrehung meldet `animationiteration`.
import { css, html, LitElement, svg, type SVGTemplateResult } from "lit";
import { defineElement } from "./define.js";
import { iconShapes, type IconShape } from "./icons.js";

const DOT: readonly IconShape[] = [{ circle: [12, 12, 3] }];

function shape(part: IconShape): SVGTemplateResult {
  if ("path" in part) return svg`<path d=${part.path}></path>`;
  if ("circle" in part) {
    const [cx, cy, r] = part.circle;
    return svg`<circle cx=${cx} cy=${cy} r=${r}></circle>`;
  }
  const [x, y, width, height, rx = 0] = part.rect;
  return svg`<rect x=${x} y=${y} width=${width} height=${height} rx=${rx}></rect>`;
}

/** SVG-Teile eines Icons für eigene SVGs (24er-Raster, Strich und Farbe setzt das umgebende Element) */
export function iconParts(name: string): SVGTemplateResult[] {
  return (iconShapes(name) ?? DOT).map(shape);
}

export class VoltgateIcon extends LitElement {
  static override properties = {
    name: { type: String, reflect: true },
    size: { type: Number },
    stroke: { type: Number },
    spin: { type: Boolean, reflect: true },
  };
  declare name: string;
  /** Kantenlänge in px */
  declare size: number;
  /** Strichstärke im 24er-Raster */
  declare stroke: number;
  /** Dreht sich, solange gesetzt */
  declare spin: boolean;

  static override styles = css`
    :host {
      display: inline-flex;
      flex: none;
      line-height: 0;
    }
    svg {
      display: block;
    }
    :host([spin]) {
      animation: voltgate-spin 0.8s linear infinite;
    }
    @keyframes voltgate-spin {
      to {
        transform: rotate(360deg);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      :host([spin]) {
        animation: none;
      }
    }
  `;

  constructor() {
    super();
    this.name = "";
    this.size = 20;
    this.stroke = 2;
    this.spin = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Rein dekorativ: Text bzw. `aria-label` trägt das umgebende Element
    this.setAttribute("aria-hidden", "true");
  }

  override render() {
    return html`<svg
      width=${this.size}
      height=${this.size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width=${this.stroke}
      stroke-linecap="round"
      stroke-linejoin="round"
      focusable="false"
    >
      ${iconParts(this.name)}
    </svg>`;
  }
}

defineElement("voltgate-icon", VoltgateIcon);
