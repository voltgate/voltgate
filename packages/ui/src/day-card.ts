// Bausteine der Tageskarten der Übersicht („Heute“, PV-Prognose, Strompreis): Diagrammfläche mit
// fester Höhe und Legende oben links, Zeitachse über einen oder zwei Tage und eine Leiste mit
// Kennzahlen unten in der Karte. Als Vorlagen und Stile für die Shadow-Roots der Views, damit
// `data-testid` in der Karte selbst liegt; die Leiste rutscht in `voltgate-card fill` nach unten.
import { css, html, nothing, type TemplateResult } from "lit";
import { uiTexts } from "./texts.js";
import "./voltgate-mode-switch.js";

/** Höhe der Diagrammfläche [px] */
export const DAY_CHART_HEIGHT = 80;

/** Freier Platz oben in der Diagrammfläche für die Legende [px]; Werte reichen bis darunter */
export const DAY_LEGEND_SPACE = 16;

/** Ein Wert der Leiste; `lead` groß (der erste), `tone` = Farb-Token wie `battery` oder `primary` */
export interface StatItem {
  label: string;
  value: string;
  lead?: boolean;
  tone?: string;
  testId?: string;
}

/** Leiste mit gleich breiten Spalten, Bezeichnung über dem Wert */
export function statStrip(items: readonly StatItem[]): TemplateResult {
  return html`<dl class="stat-strip" style="--stat-columns: ${items.length}">
    ${items.map(
      (item) =>
        html`<div>
          <dt>${item.label}</dt>
          ${statValue(item)}
        </div>`,
    )}
  </dl>`;
}

/** Wert ohne Leerraum um den Text (Tests und Screenreader lesen ihn genau so) */
function statValue(item: StatItem): TemplateResult {
  const tone = item.tone ? `color: var(--voltgate-color-${item.tone})` : nothing;
  const lead = item.lead ? "lead" : nothing;
  const testId = item.testId ?? nothing;
  return html`<dd
    class=${lead}
    style=${tone}
    data-testid=${testId}
    .textContent=${item.value}
  ></dd>`;
}

/** Beschriftung der Zeitachse; Ränder bündig, sonst mittig (bei Zeitumstellung genügt das) */
export function dayAxis(days: 1 | 2): TemplateResult {
  const texts = uiTexts();
  const labels = days === 2 ? [texts.today, "12", texts.tomorrow, "12", "24 h"] : AXIS_ONE_DAY;
  return html`<div class="day-axis" aria-hidden="true">
    ${labels.map((label, i) => {
      const shift = i === 0 ? 0 : i === labels.length - 1 ? 100 : 50;
      const day = days === 2 && (i === 0 || i === 2);
      return html`<span
        class=${day ? "day" : nothing}
        style="left: ${i * 25}%; transform: translateX(-${shift}%)"
        >${label}</span
      >`;
    })}
  </div>`;
}

const AXIS_ONE_DAY = ["0", "6", "12", "18", "24 h"];

/** Zeitraum aus den Einstellungen einer Karte (`{days: 2}`); alles andere ist ein Tag */
export function cardDays(options: Readonly<Record<string, unknown>> | undefined): 1 | 2 {
  return options?.days === 2 ? 2 : 1;
}

/** Umschalter „1 Tag | 2 Tage“ für den Kopf einer Karte (Slot `actions`) */
export function daysSwitch(days: 1 | 2, onChange: (days: 1 | 2) => void): TemplateResult {
  const texts = uiTexts();
  const options = [
    { value: "1", label: texts.oneDay },
    { value: "2", label: texts.twoDays },
  ];
  return html`<voltgate-mode-switch
    slot="actions"
    size="sm"
    label=${texts.period}
    .options=${options}
    value=${String(days)}
    data-testid="days"
    @voltgate-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      onChange(event.detail.value === "2" ? 2 : 1);
    }}
  ></voltgate-mode-switch>`;
}

export const dayCardStyles = css`
  .day-chart {
    position: relative;
    height: ${DAY_CHART_HEIGHT}px;
  }
  .day-legend {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    gap: 10px;
    padding-right: 4px;
    font-size: var(--voltgate-font-size-caption);
    color: var(--voltgate-color-muted);
    background: color-mix(in srgb, var(--voltgate-color-surface) 85%, transparent);
  }
  .day-legend i {
    display: inline-block;
    vertical-align: middle;
    margin-right: 4px;
  }
  .day-axis {
    position: relative;
    height: 16px;
    margin-top: 2px;
    font-size: var(--voltgate-font-size-caption);
    color: var(--voltgate-color-muted);
  }
  .day-axis span {
    position: absolute;
    top: 0;
    white-space: nowrap;
  }
  .day-axis .day {
    font-weight: var(--voltgate-font-weight-bold);
    color: var(--voltgate-color-text);
  }
  .stat-strip {
    display: grid;
    grid-template-columns: repeat(var(--stat-columns), minmax(0, 1fr));
    gap: 8px;
    align-items: end;
    margin: auto 0 0;
    padding-top: 10px;
    border-top: 1px solid var(--voltgate-color-divider);
  }
  .stat-strip dt {
    overflow: hidden;
    color: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-caption);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .stat-strip dd {
    margin: 2px 0 0;
    font-size: var(--voltgate-font-size-sm);
    font-weight: var(--voltgate-font-weight-bold);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .stat-strip dd.lead {
    font-size: var(--voltgate-font-size-lg);
    font-weight: var(--voltgate-font-weight-heavy);
    line-height: 1.1;
  }
`;
