// Kurve des geplanten Ladestands im Popup der Hausbatterie: 24 h ab jetzt mit Netzladen als Spalten,
// Aufheben schraffiert, Sonne als Streifen unter der Grundlinie, Achse und Legende. Linie und Fläche
// sind ein gedehntes SVG, alles andere HTML in Prozent, damit sich die Grafik ohne Messen anpasst.
// Ablesen mit Maus, Finger und Tastatur wie im Verlauf; Esc hebt zuerst die Auswahl auf. Rechnung in
// `outlook-plan-model.ts`.
import type { AssetOutlook } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import { RangePointerController, readoutText, selectionOf, type Readout } from "@voltgate/ui";
import { html, LitElement, nothing, svg, type PropertyValues } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { SMALL_FONT, VALUE_FONT, type Spot } from "./outlook-plan-labels.js";
import {
  planChart,
  planLabel,
  planReadout,
  stepIndex,
  stepsOf,
  type PlanChart,
  type PlanPoint,
  type PlanStep,
  type StepRange,
} from "./outlook-plan-model.js";
import { planStyles } from "./outlook-plan-styles.js";
import type { StoragePlan } from "./outlook-storage-model.js";

const NS = "view-overview.outlook.plan";
/** Zeilen der Wertekarte: Ladestand, Netzladen bzw. Aufheben, Strompreis */
const READOUT_ROWS = 3;

export class OutlookPlan extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    outlook: { attribute: false },
    plan: { attribute: false },
    frozen: { type: Boolean },
  };
  static override styles = planStyles;
  declare ctx: ViewContext;
  declare outlook: AssetOutlook;
  /** Strategie mit der Kurve, aus `planOf(outlook)` */
  declare plan: StoragePlan;
  /** Letzter Stand nach einem Fehler: nicht ablesbar */
  declare frozen: boolean;
  private steps: PlanStep[] = [];
  private readonly pointer = new RangePointerController(this, {
    target: () => this.surface(),
    count: () => this.steps.length,
    indexAt: (clientX) => this.indexAt(clientX),
  });
  /** Die Wertekarte rechnet mit der Breite der Grafik */
  private readonly resize = new ResizeObserver(() => this.requestUpdate());

  constructor() {
    super();
    this.frozen = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.resize.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.resize.disconnect();
  }

  /** Nach einem Neuladen bleibt die Auswahl an ihrer Uhrzeit, bei einem anderen Gerät entfällt sie */
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("outlook") && !changed.has("plan")) return;
    const before = this.steps;
    this.steps = stepsOf(this.plan);
    const previous = changed.get("outlook");
    if (previous && previous.asset !== this.outlook.asset) this.pointer.reset();
    else this.keepSelection(before);
  }

  private keepSelection(before: readonly PlanStep[]): void {
    const indexOf = (index: number) => stepIndex(this.steps, before[index]?.start ?? 0);
    const { range } = this.pointer.state;
    if (!range) return this.pointer.remap(indexOf);
    // Der Anfang kann schon vergangen sein, dann bleibt der Rest des Zeitraums
    const [from, to] = [indexOf(range.from) ?? 0, indexOf(range.to)];
    if (to === null || from >= to) this.pointer.setRange(null);
    else this.pointer.setRange({ from, to });
  }

  override render() {
    const env = this.env();
    const chart = planChart(this.outlook, this.plan, env);
    const range = this.selected();
    const source = { outlook: this.outlook, plan: this.plan, steps: this.steps };
    const readout = range && planReadout(range, source, env);
    return html`<h3>${env.t(`${NS}.title`)}</h3>
      <div class="chart" data-testid="outlook-plan">
        ${this.renderReadout(range, readout)}
        <div class="plot">
          ${this.renderRest(chart)} ${this.renderColumns(chart)} ${this.renderLevels(chart)}
          ${this.renderCurve(chart)} ${this.renderReserve(chart)}
          ${chart.points.map((point) => this.renderPoint(point))} ${this.renderSelection(range)}
          ${this.renderSurface(range, readout)}
        </div>
        ${this.renderSun(chart)} ${this.renderAxis(chart)}
      </div>
      ${this.renderLegend(chart)}`;
  }

  private env() {
    return { t: this.ctx.t, locale: this.ctx.locale(), timezone: this.ctx.timezone() };
  }

  private selected(): StepRange | null {
    const selection = selectionOf(this.pointer.state);
    if (!selection || this.frozen) return null;
    if (selection.kind === "range") return { from: selection.from, to: selection.to };
    return { from: selection.index, to: selection.index };
  }

  private renderReadout(range: StepRange | null, readout: Readout | null) {
    const width = this.surface()?.getBoundingClientRect().width ?? 0;
    const edges = range && this.edges(range);
    return html`<voltgate-readout
      .readout=${readout}
      .start=${((edges?.left ?? 0) / 100) * width}
      .x=${((edges?.right ?? 0) / 100) * width}
      .width=${width}
      .hint=${this.frozen ? "" : this.ctx.t(`${NS}.hint`)}
      .reserve=${READOUT_ROWS}
    ></voltgate-readout>`;
  }

  /** Schraffur nach dem Ende des Plans, mit dem Grund */
  private renderRest({ rest }: PlanChart) {
    if (!rest) return nothing;
    return html`<div class="rest" data-testid="outlook-rest" style="left: ${rest.left}%">
      ${rest.fits ? html`<span data-label>${rest.text}</span>` : nothing}
    </div>`;
  }

  /** Netzladen und Aufheben als Spalten über die ganze Höhe, mindestens 5 px breit */
  private renderColumns({ columns }: PlanChart) {
    return columns.map(
      ({ mode, left, width }) =>
        html`<div
          class="column ${mode}"
          data-mode=${mode}
          style=${styleMap({ "--left": `${left}%`, "--width": `${width}%` })}
        ></div>`,
    );
  }

  private renderLevels({ levels }: PlanChart) {
    return html`${[...levels, { value: 0, text: "" }].map(
      ({ value, text }) =>
        html`<div class="level" style="top: ${100 - value}%">
          ${text ? html`<span data-label>${text}</span>` : nothing}
        </div>`,
    )}`;
  }

  private renderCurve({ curve, reserve }: PlanChart) {
    const line = curve.map(({ x, y }) => `${x},${y}`).join(" ");
    const [first, last] = [curve[0]?.x ?? 0, curve.at(-1)?.x ?? 0];
    return html`<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <polygon class="area" points="${first},100 ${line} ${last},100"></polygon>
      ${
        reserve
          ? svg`<line class="reserve" x1=${first} x2=${last} y1=${reserve.y} y2=${reserve.y}></line>`
          : nothing
      }
      <polyline class="line" points=${line}></polyline>
    </svg>`;
  }

  private renderReserve({ reserve }: PlanChart) {
    return reserve?.spot ? this.renderLabel(reserve.text, reserve.spot, "small") : nothing;
  }

  private renderPoint({ x, y, text, spot }: PlanPoint) {
    return html`<span class="point" style="left: ${x}%; top: ${y}%"></span>
      ${spot ? this.renderLabel(text, spot, "value") : nothing}`;
  }

  private renderLabel(text: string, { anchor, align, side }: Spot, size: "small" | "value") {
    const { line } = size === "small" ? SMALL_FONT : VALUE_FONT;
    const style = { left: `${anchor.x}%`, top: `${anchor.y}%`, lineHeight: `${line}px` };
    return html`<span class="label ${size} ${align} ${side}" data-label style=${styleMap(style)}
      >${text}</span
    >`;
  }

  /** Hinterlegt die gewählte Viertelstunde bzw. den Zeitraum */
  private renderSelection(range: StepRange | null) {
    if (!range) return nothing;
    const { left, right } = this.edges(range);
    return html`<div class="band" style="left: ${left}%; width: ${right - left}%"></div>`;
  }

  /** Ränder der gewählten Schritte in Prozent der Breite */
  private edges({ from, to }: StepRange): { left: number; right: number } {
    const { outlook, steps } = this;
    const share = (ts: number) => ((ts - outlook.from) / (outlook.to - outlook.from)) * 100;
    return {
      left: share(steps[from]?.start ?? outlook.from),
      right: share(steps[to]?.end ?? outlook.from),
    };
  }

  private renderSurface(range: StepRange | null, readout: Readout | null) {
    return html`<div
      class="surface"
      role="slider"
      tabindex="0"
      aria-label=${planLabel(this.outlook, this.plan, this.env())}
      aria-valuemin="0"
      aria-valuemax=${Math.max(this.steps.length - 1, 0)}
      aria-valuenow=${range?.to ?? 0}
      aria-valuetext=${readoutText(readout) || "–"}
      @keydown=${this.onKey}
    ></div>`;
  }

  /** Esc hebt zuerst die Auswahl auf (das macht der Zeiger); ohne Auswahl schließt es das Popup */
  private readonly onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && selectionOf(this.pointer.state)) event.preventDefault();
  };

  private renderSun({ sun }: PlanChart) {
    return html`<div class="sun-track" aria-hidden="true">
      ${sun.map(
        ({ left, width }) => html`<div class="sun" style="left: ${left}%; width: ${width}%"></div>`,
      )}
    </div>`;
  }

  private renderAxis({ marks, end }: PlanChart) {
    return html`<div class="axis" aria-hidden="true">
      <span data-mark style="left: 0">${this.ctx.t("view-overview.outlook.now")}</span>
      ${marks.map(
        ({ left, label }) =>
          html`<span class="mark" data-mark style="left: ${left}%">${label}</span>`,
      )}
      <span data-mark style="right: 0">${end}</span>
    </div>`;
  }

  /** Nur die Reihen, die in der Grafik vorkommen */
  private renderLegend({ columns, sun, rest }: PlanChart) {
    const has = (mode: string) => columns.some((column) => column.mode === mode);
    const shown = { charge: has("charge"), hold: has("hold"), sun: sun.length > 0 };
    const items = Object.entries(shown).flatMap(([id, visible]) =>
      visible ? [{ id, text: this.ctx.t(`${NS}.${id}`) }] : [],
    );
    if (rest && !rest.fits) items.push({ id: "pending", text: rest.text });
    if (items.length === 0) return nothing;
    return html`<ul class="legend" data-testid="outlook-legend">
      ${items.map(({ id, text }) => html`<li><span class="swatch ${id}"></span>${text}</li>`)}
    </ul>`;
  }

  private surface(): HTMLElement | null {
    return this.renderRoot?.querySelector<HTMLElement>(".surface") ?? null;
  }

  /** Schritt unter dem Zeiger; die Schritte sind am Anfang und Ende kürzer */
  private indexAt(clientX: number): number {
    const rect = this.surface()?.getBoundingClientRect();
    if (!rect?.width) return 0;
    const { from, to } = this.outlook;
    const ts = from + ((clientX - rect.left) / rect.width) * (to - from);
    const index = this.steps.findIndex((step) => ts < step.end);
    return index === -1 ? this.steps.length - 1 : index;
  }
}

if (!customElements.get("view-overview-outlook-plan"))
  customElements.define("view-overview-outlook-plan", OutlookPlan);
