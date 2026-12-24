// Zeile der Karte „Strategien“ im Gerätedetail: Schalter, Knopf mit Nummer, Name und Kurzinfo,
// aufgeklappt das Formular aus dem Settings-Schema (auch bei ausgeschalteter Strategie) und die
// Wirkungszeile. Ändert nichts selbst: meldet den Entwurf als `voltgate-draft-change`.
import { checkSettingValues } from "@voltgate/sdk/internal";
import type {
  AssetOutlook,
  SettingsSchema,
  SettingValues,
  StrategyInfo,
  StrategyTargetBody,
} from "@voltgate/sdk/schema";
import type { FormErrors, NodeOption, VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { store, StoreController, t } from "../../store.js";
import { timezone } from "../../view-context.js";
import { effectText, statsOf } from "./outlook-model.js";

const NS = "shell.devices.strategies";
/** Ohne Ergebnis der Strategie (Leser ohne Erlaubnis, noch nicht geladen) */
const NO_RESULT = "–";

/** Inhalt von `voltgate-draft-change` */
export interface DraftChange {
  key: string;
  patch: Partial<StrategyTargetBody>;
  /** Felder gültig (wie der Core prüft) */
  valid: boolean;
  errors: FormErrors;
}

export class StrategyRow extends LitElement {
  static override properties = {
    strategy: { attribute: false },
    body: { attribute: false },
    schema: { attribute: false },
    outlook: { attribute: false },
    errors: { attribute: false },
    error: { type: String },
    nodes: { attribute: false },
    readonly: { type: Boolean, reflect: true },
    expanded: { state: true },
  };
  static override styles = css`
    :host {
      display: block;
      border-top: 1px solid var(--voltgate-color-divider);
      padding: var(--voltgate-space-2) 0;
    }
    .head {
      display: flex;
      align-items: center;
      gap: var(--voltgate-space-3);
    }
    .open {
      display: flex;
      flex: 1;
      align-items: center;
      gap: var(--voltgate-space-2);
      min-width: 0;
      padding: 4px 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .open:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
      border-radius: var(--voltgate-radius-control);
    }
    .text {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
    }
    .name {
      font-weight: 600;
    }
    .muted {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
    }
    .body {
      display: grid;
      gap: var(--voltgate-space-3);
      padding: var(--voltgate-space-2) 0 var(--voltgate-space-2) 48px;
    }
    .effect {
      color: var(--voltgate-color-muted);
    }
  `;
  declare strategy: StrategyInfo;
  /** Stand des Entwurfs */
  declare body: StrategyTargetBody;
  declare schema: SettingsSchema;
  /** Ausblick mit Entwurf; `null` bis zur ersten Antwort */
  declare outlook: AssetOutlook | null;
  declare errors: FormErrors;
  /** Fehler beim Speichern dieser Strategie */
  declare error: string;
  declare nodes: NodeOption[];
  declare readonly: boolean;
  declare expanded: boolean;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { outlook: null, errors: {}, error: "", nodes: [] });
    Object.assign(this, { readonly: false, expanded: false });
  }

  override render() {
    return html`<div class="head">
        ${this.readonly ? nothing : this.renderToggle()} ${this.renderOpen()}
      </div>
      ${this.expanded ? this.renderBody() : nothing}`;
  }

  private renderToggle() {
    return html`<voltgate-toggle
      data-testid="strategy-toggle"
      .checked=${this.body.enabled}
      label=${t(this.strategy.name)}
      @voltgate-change=${this.onToggle}
    ></voltgate-toggle>`;
  }

  private renderOpen() {
    return html`<button
      class="open"
      type="button"
      aria-expanded=${this.expanded ? "true" : "false"}
      @click=${() => (this.expanded = !this.expanded)}
    >
      <span class="text">
        <span class="name">${this.strategy.priority} ${t(this.strategy.name)}</span>
        <span class="muted" data-testid="strategy-summary">${this.summary()}</span>
      </span>
      <voltgate-icon name=${this.expanded ? "chev-u" : "chev-d"} size="16"></voltgate-icon>
    </button>`;
  }

  private renderBody() {
    return html`<div class="body">
      ${this.renderIntro()}
      <voltgate-form
        .schema=${this.schema}
        .values=${this.body.config}
        .errors=${this.errors}
        .nodes=${this.nodes}
        .t=${t}
        ?readonly=${this.readonly}
        @voltgate-change=${this.onForm}
      ></voltgate-form>
      <span class="effect" data-testid="strategy-effect">${this.effect()}</span>
    </div>`;
  }

  /** Fehler beim Speichern und Beschreibung der Strategie über dem Formular */
  private renderIntro() {
    const { error, strategy } = this;
    return html`${
      error
        ? html`<voltgate-banner variant="danger" role="alert">${error}</voltgate-banner>`
        : nothing
    }
    ${strategy.description ? html`<span class="muted">${t(strategy.description)}</span>` : nothing}`;
  }

  /** Kurzinfo: `note` der Strategie, sonst „Aus“ bzw. „Kein Zeitplan“; ohne Ergebnis „–“ */
  private summary(): string {
    if (!this.body.enabled) return t(`${NS}.off`);
    const entry = this.entry();
    if (!entry) return NO_RESULT;
    if (entry.state === "failed") return t(`${NS}.failed`);
    return entry.note ? t(entry.note.key, entry.note.params) : t(`${NS}.noPlan`);
  }

  /** Wirkungszeile aus den Slots dieser Strategie */
  private effect(): string {
    if (!this.body.enabled) return t(`${NS}.effect.off`);
    const entry = this.entry();
    if (!entry || entry.state !== "ok" || !this.outlook) return NO_RESULT;
    const stats = statsOf(this.outlook, timezone(), this.strategy.key);
    return effectText(stats, t, store.i18n.locale);
  }

  private entry() {
    return this.outlook?.strategies.find((each) => each.key === this.strategy.key);
  }

  private readonly onToggle = (event: CustomEvent<{ checked: boolean }>) => {
    // Nicht bis zur Seite durchreichen: dort heißt `voltgate-change` etwas anderes
    event.stopPropagation();
    this.emit({ enabled: event.detail.checked }, this.body.config);
  };

  private readonly onForm = (event: Event) => {
    event.stopPropagation();
    const form = event.currentTarget as VoltgateForm;
    const config = form.value as SettingValues;
    this.emit({ config }, config);
  };

  private emit(patch: Partial<StrategyTargetBody>, config: SettingValues): void {
    const { errors } = checkSettingValues(this.schema, config);
    const detail: DraftChange = {
      key: this.strategy.key,
      patch,
      valid: Object.keys(errors).length === 0,
      errors,
    };
    this.dispatchEvent(new CustomEvent("voltgate-draft-change", { detail, bubbles: true }));
  }
}

customElements.define("voltgate-device-strategy-row", StrategyRow);
