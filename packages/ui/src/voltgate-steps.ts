// Schrittanzeige („.a-steps“): je Schritt ein Balken mit Beschriftung; erledigte Schritte hellblau,
// der aktive in der Primärfarbe und fett (`aria-current="step"`), offene grau
import { css, html, LitElement } from "lit";
import { defineElement } from "./define.js";

export class VoltgateSteps extends LitElement {
  static override properties = {
    steps: { attribute: false },
    current: { type: Number },
    label: { type: String },
  };
  /** Beschriftungen der Schritte, z. B. „1 · Gerät“ */
  declare steps: string[];
  /** Index des aktiven Schritts (ab 0) */
  declare current: number;
  /** Name der Liste für Screenreader */
  declare label: string;

  static override styles = css`
    ol {
      display: flex;
      gap: 8px;
      margin: 10px 0 16px;
      padding: 0;
      list-style: none;
    }
    li {
      flex: 1;
      padding-top: 6px;
      border-top: 3px solid var(--voltgate-color-step-track);
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-label);
    }
    li.done {
      border-color: var(--voltgate-color-step-done);
    }
    li.on {
      border-color: var(--voltgate-color-primary);
      color: var(--voltgate-color-text);
      font-weight: var(--voltgate-font-weight-bold);
    }
  `;

  constructor() {
    super();
    this.steps = [];
    this.current = 0;
    this.label = "";
  }

  override render() {
    return html`<ol aria-label=${this.label}>
      ${this.steps.map(
        (step, index) =>
          html`<li
            class=${this.stateOf(index)}
            aria-current=${index === this.current ? "step" : "false"}
          >
            ${step}
          </li>`,
      )}
    </ol>`;
  }

  private stateOf(index: number): string {
    if (index < this.current) return "done";
    return index === this.current ? "on" : "";
  }
}

defineElement("voltgate-steps", VoltgateSteps);
