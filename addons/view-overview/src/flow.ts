// Energiefluss als SVG (Entwurf D „Fokus auf Verbrauch“): vier feste Knoten um einen Mittelpunkt, Pfeilspitzen
// in Flussrichtung auf den Linien zu PV, Netz und Batterie, die Sonne glüht bei PV, die Batterie zeigt Segmente.
// Ein Klick auf den Ring „Verbrauch“ (nicht auf dem Telefon) rückt das Diagramm zusammen und zeigt rechts die
// aktiven Geräte; ein zweiter Klick schließt. Modell in flow-model.ts, Stile in flow-styles.ts.
import type { ConsumerStatus, SiteLive } from "@voltgate/sdk/schema";
import { iconParts } from "@voltgate/ui";
import { html, LitElement, nothing, svg, type PropertyValues } from "lit";
import {
  ARROW_AT,
  batteryMotion,
  batterySegments,
  CENTER,
  flowDevices,
  flowNodes,
  HEIGHT,
  WIDTH,
  type FlowDevices,
  type FlowNode,
} from "./flow-model.js";
import { flowStyles } from "./flow-styles.js";
import { powerText } from "./format.js";
import { IDLE_POWER } from "./kpis.js";

/** Einrückung des Diagramms in der breiten viewBox; rechts ist Platz für die Geräte */
const INSET = 55;
const WIDE = WIDTH + 2 * INSET;
/** Abstand der Gerätezeilen im Fokus */
const ROW = 44;
/** Längere Gerätenamen werden gekürzt, damit sie nicht in die Leistung laufen */
const NAME_MAX = 18;

type Translate = (key: string, params?: Record<string, string | number>) => string;

interface DeviceRow {
  id: string;
  name: string;
  power: number;
  note: string;
  tone: string;
}

const rowY = (index: number, count: number) => CENTER.y + (index - (count - 1) / 2) * ROW;
const shortName = (name: string) =>
  name.length > NAME_MAX ? `${name.slice(0, NAME_MAX - 1).trimEnd()}…` : name;

export class FlowDiagram extends LitElement {
  static override properties = {
    live: { attribute: false },
    consumers: { attribute: false },
    t: { attribute: false },
    locale: { type: String },
    interactive: { type: Boolean },
    focused: { state: true },
  };
  declare live: SiteLive | undefined;
  declare consumers: readonly ConsumerStatus[];
  declare t: Translate;
  declare locale: string;
  /** Fokus auf „Verbrauch“ möglich (breite Ansicht, nicht auf dem Telefon) */
  declare interactive: boolean;
  declare focused: boolean;

  static override styles = flowStyles;

  constructor() {
    super();
    this.live = undefined;
    this.consumers = [];
    this.t = (key) => key;
    this.locale = "de";
    this.interactive = false;
    this.focused = false;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("interactive") && !this.interactive) this.focused = false;
  }

  override render() {
    if (!this.live) return nothing;
    const nodes = flowNodes(this.live);
    const devices = flowDevices(this.live, this.consumers);
    const width = this.interactive ? WIDE : WIDTH;
    return html`<div class=${this.wrapClass(nodes)}>
      <svg viewBox="0 -6 ${width} ${HEIGHT + 30}" role="img" aria-label=${this.imageLabel(devices)}>
        <g transform="translate(${this.interactive ? INSET : 0} 0)">
          ${this.renderDiagram(nodes, devices)}
        </g>
      </svg>
      ${this.renderButton()}
    </div>`;
  }

  /** Linien, Mittelpunkt und Pfeile unter den Knoten, die Geräte dazwischen */
  private renderDiagram(nodes: FlowNode[], devices: FlowDevices) {
    return svg`${nodes.map((node) => this.renderLine(node))}
      <circle class="mv hub" cx=${CENTER.x} cy=${CENTER.y} r="7" fill="var(--voltgate-color-text)" />
      ${nodes.map((node) => this.renderArrow(node))}
      ${this.interactive ? this.renderDevices(devices) : nothing}
      ${nodes.map((node) => this.renderNode(node, devices))}`;
  }

  private wrapClass(nodes: FlowNode[]): string {
    const pv = nodes.find((node) => node.id === "pv")?.power ?? 0;
    const classes = ["wrap", this.interactive && "interactive", this.focused && "focus"];
    return [...classes, pv >= IDLE_POWER && "pv-on"].filter(Boolean).join(" ");
  }

  /** Im Fokus stehen die gezeigten Geräte auch in der Beschriftung des Bildes */
  private imageLabel(devices: FlowDevices): string {
    const title = this.t("view-overview.flow.title");
    if (!this.focused) return title;
    const list = this.deviceRows(devices).map((row) => `${row.name} ${this.power(row.power)}`);
    return `${title}. ${this.t("view-overview.flow.devices", { list: list.join(", ") })}`;
  }

  /** Linie zum Mittelpunkt; das Netz gestrichelt und dünner wie im Entwurf */
  private renderLine(node: FlowNode) {
    const grid = node.id === "grid";
    return svg`<line class="mv line-${node.id}" x1=${node.x} y1=${node.y} x2=${CENTER.x} y2=${CENTER.y}
      stroke="var(--voltgate-color-${node.tone})" stroke-width=${grid ? 2.5 : 4}
      stroke-linecap="round" stroke-dasharray=${grid ? "2 7" : "none"} />`;
  }

  /** Pfeilspitze in der Mitte der Linie, nur mit Fluss */
  private renderArrow(node: FlowNode) {
    const at = ARROW_AT[node.id];
    if (!at || node.arrow === null) return nothing;
    return svg`<g class="mv arrow-${node.id}"><path data-arrow=${node.id}
      transform="translate(${at.x} ${at.y}) rotate(${node.arrow})" d="M-4.5,-5 L5,0 L-4.5,5 Z"
      fill="var(--voltgate-color-${node.tone})" stroke="var(--voltgate-color-surface)"
      stroke-width="1.5" stroke-linejoin="round" /></g>`;
  }

  /** Kreis mit Symbol; die Texte von PV, Netz und Batterie blenden im Fokus aus, „Verbrauch“ bleibt */
  private renderNode(node: FlowNode, devices: FlowDevices) {
    const power = node.power === null ? "" : String(Math.round(node.power));
    const consumption = node.id === "consumption";
    return svg`<g class="mv node-${node.id}" data-node=${node.id} data-power=${power}
        style="color: var(--voltgate-color-${node.tone})">
        ${node.id === "pv" ? this.renderHalo(node) : nothing}
        <circle class="ring" cx=${node.x} cy=${node.y} r="30" fill="var(--voltgate-color-surface)"
          stroke="currentColor" stroke-width="3" />
        ${this.renderIcon(node)} ${consumption ? this.renderText(node) : nothing}
        ${consumption ? this.renderBadge(node, devices.count) : nothing}
      </g>
      ${consumption ? nothing : svg`<g class="aside">${this.renderText(node)}</g>`}`;
  }

  private renderHalo(node: FlowNode) {
    return svg`<circle class="halo" cx=${node.x} cy=${node.y} r="30" fill="currentColor"
      fill-opacity="0.25" />`;
  }

  private renderIcon(node: FlowNode) {
    if (node.id === "battery") return this.renderBattery(node);
    const icon = svg`<svg x=${node.x - 12} y=${node.y - 12} width="24" height="24" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
      >${iconParts(node.icon)}</svg>`;
    return node.id === "pv" ? svg`<g class="sun">${icon}</g>` : icon;
  }

  /** Batterie mit vier Segmenten nach Ladestand; Laden und Entladen bewegen ein Segment */
  private renderBattery(node: FlowNode) {
    const segments = batterySegments(node.soc, batteryMotion(node.power));
    return svg`<g transform="translate(${node.x - 0.5} ${node.y}) scale(0.82)" fill="currentColor">
      <rect x="-17.5" y="-10" width="32" height="20" rx="4" fill="var(--voltgate-color-surface)"
        stroke="currentColor" stroke-width="2" />
      <rect x="14.5" y="-4" width="3" height="8" rx="1" />
      ${segments.map(
        (segment, index) => svg`<rect class="seg seg-${segment}" data-segment=${segment}
          x=${-14.5 + index * 6.8} y="-7" width="5.5" height="14" rx="1" />`,
      )}
    </g>`;
  }

  /** Zahl der aktiven Geräte am Ring, nur wenn der Fokus möglich ist */
  private renderBadge(node: FlowNode, count: number) {
    if (!this.interactive || count === 0) return nothing;
    return svg`<circle cx=${node.x + 22} cy=${node.y - 22} r="9" fill="var(--voltgate-color-home)"
        stroke="var(--voltgate-color-surface)" stroke-width="2" />
      <text class="badge" data-testid="flow-count" x=${node.x + 22} y=${node.y - 18}
        text-anchor="middle">${count}</text>`;
  }

  /** Oben und unten steht der Text rechts neben dem Kreis, links und rechts darunter */
  private renderText(node: FlowNode) {
    const beside = node.x === CENTER.x;
    const x = beside ? node.x + 42 : node.x;
    const anchor = beside ? "start" : "middle";
    const [labelY, valueY] = beside ? [node.y + 5, node.y + 22] : [node.y + 48, node.y + 66];
    const sub = this.subText(node);
    const value = node.stale ? "value outdated" : "value";
    return svg`<text class="label" x=${x} y=${labelY} text-anchor=${anchor}>${this.label(node)}</text>
      <text class=${value} x=${x} y=${valueY} text-anchor=${anchor}>${this.value(node)}${this.state(node)}</text>
      ${sub ? svg`<text class="sub" x=${x} y=${valueY + 17} text-anchor=${anchor}>${sub}</text>` : nothing}`;
  }

  private label(node: FlowNode): string {
    if (node.id === "battery" && node.soc !== null)
      return this.t("view-overview.flow.batterySoc", { soc: Math.round(node.soc) });
    return this.t(`view-overview.flow.${node.id}`);
  }

  private value(node: FlowNode): string {
    return node.power === null ? "–" : this.power(Math.abs(node.power));
  }

  /** „lädt“ bzw. „entlädt“ hinter der Leistung der Batterie */
  private state(node: FlowNode) {
    const motion = node.id === "battery" ? batteryMotion(node.power) : "idle";
    if (motion === "idle") return nothing;
    return svg`<tspan class="state" dx="4">${this.t(`view-overview.flow.${motion}`)}</tspan>`;
  }

  /** Zeile unter dem Wert: Richtung am Netz und „veraltet“, z. B. „Bezug · veraltet“ */
  private subText(node: FlowNode): string {
    const direction = node.id === "grid" ? this.direction(node) : "";
    const stale = node.stale ? this.t("view-overview.stale") : "";
    return [direction, stale].filter(Boolean).join(" · ");
  }

  /** „Bezug“ bzw. „Einspeisung“ unter dem Netz */
  private direction(node: FlowNode): string {
    if (node.power === null || Math.abs(node.power) < IDLE_POWER) return "";
    return this.t(node.power > 0 ? "view-overview.flow.import" : "view-overview.flow.export");
  }

  private renderDevices(devices: FlowDevices) {
    const rows = this.deviceRows(devices);
    return svg`<g class="devices" aria-hidden="true">
      ${rows.map((row, index) => this.renderDevice(row, rowY(index, rows.length)))}
    </g>`;
  }

  /** Die größten Verbraucher mit Modus, darunter „Haus“ als Rest */
  private deviceRows(devices: FlowDevices): DeviceRow[] {
    const rows = devices.shown.map((device) => ({
      ...device,
      note: device.mode ? this.t(`core.control.mode.${device.mode}`) : "",
      tone: "consumer",
    }));
    if (devices.rest === null) return rows;
    const note =
      devices.hidden > 0
        ? this.t("view-overview.flow.restOthers", { count: devices.hidden })
        : this.t("view-overview.flow.restNote");
    const rest = { id: "rest", name: this.t("view-overview.flow.rest"), power: devices.rest };
    return [...rows, { ...rest, note, tone: "home" }];
  }

  /** Ast vom Ring „Verbrauch“ (im Fokus bei x 253) zum Gerät, Name und Leistung in einer Zeile */
  private renderDevice(row: DeviceRow, y: number) {
    const color = `var(--voltgate-color-${row.tone})`;
    return svg`<g data-device=${row.id}>
      <path d="M283,${CENTER.y} C303,${CENTER.y} 303,${y} 321,${y}" fill="none" stroke=${color}
        stroke-width="2" stroke-linecap="round" />
      <circle cx="325" cy=${y} r="5" fill=${color} />
      <text class="device-name" x="335" y=${y - 2}>${shortName(row.name)}</text>
      <text class="device-value" x="520" y=${y - 2} text-anchor="end">${this.power(row.power)}</text>
      <text class="sub" x="335" y=${y + 14}>${row.note}</text>
    </g>`;
  }

  /** Klickfläche nur auf dem Ring „Verbrauch“ */
  private renderButton() {
    if (!this.interactive) return nothing;
    const key = this.focused ? "hideDevices" : "showDevices";
    return html`<button
      type="button"
      data-testid="flow-focus"
      aria-expanded=${String(this.focused)}
      aria-label=${this.t(`view-overview.flow.${key}`)}
      @click=${() => (this.focused = !this.focused)}
    ></button>`;
  }

  private power(watts: number): string {
    return powerText(watts, this.locale);
  }
}

if (!customElements.get("view-overview-flow"))
  customElements.define("view-overview-flow", FlowDiagram);
