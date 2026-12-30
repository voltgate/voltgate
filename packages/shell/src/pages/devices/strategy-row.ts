// Zeile der Karte „Strategien“ im Gerätedetail (Entwurf F): Schalter, Knopf mit Farbe der Strategie
// in der Vorschau, Name (ohne Nummer: `priority` zählt über alle Strategien des Hauses, hier stehen
// nur die passenden) und Kurzinfo; aufgeklappt eingerückt auf grauer Fläche die Beschreibung, das
// kompakte Formular aus dem Settings-Schema (auch bei ausgeschalteter Strategie) und die
// Wirkungszeile „→ …“. Auf- und Zuklappen entscheidet die Karte (`voltgate-row-open`), damit nur
// eine Zeile offen ist. Ändert nichts selbst: meldet den Entwurf als `voltgate-draft-change`.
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
    expanded: { type: Boolean, reflect: true },
    color: { type: String },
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
      padding: var(--voltgate-space-1) 0;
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
    .swatch {
      flex: none;
      width: 10px;
      height: 10px;
      border-radius: 2px;
    }
    .chev {
      flex: none;
      color: var(--voltgate-color-muted);
    }
    .muted {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
    }
    .body {
      display: grid;
      gap: var(--voltgate-space-3);
      /* links: Schalter (36 px) und Abstand der Kopfzeile */
      margin: var(--voltgate-space-2) 0 0 calc(36px + var(--voltgate-space-3));
      padding: var(--voltgate-layout-gap) var(--voltgate-space-4);
      border-radius: var(--voltgate-radius-md);
      background: var(--voltgate-color-neutral-subtle);
    }
    @media (max-width: 899px) {
      .body {
        margin-left: 0;
      }
    }
    .effect {
      padding-top: var(--voltgate-space-2);
      border-top: 1px solid var(--voltgate-color-divider);
      font-weight: 600;
      color: var(--voltgate-color-muted);
    }
    /* Pfeil nur zur Optik, nicht im Text der Zeile */
    .effect::before {
      content: "→ " / "";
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
  /** Aufgeklappt; setzt die Karte */
  declare expanded: boolean;
  /** Farbe der Strategie in der Vorschau (CSS-Wert) */
  declare color: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { outlook: null, errors: {}, error: "", nodes: [] });
    Object.assign(this, { readonly: false, expanded: false, color: "" });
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
      @click=${this.onOpen}
    >
      <span class="swatch" style="background: ${this.color}" aria-hidden="true"></span>
      <span class="text">
        <span class="name">${t(this.strategy.name)}</span>
        <span class="muted" data-testid="strategy-summary">${this.summary()}</span>
      </span>
      <voltgate-icon
        class="chev"
        name=${this.expanded ? "chev-d" : "chev-r"}
        size="16"
      ></voltgate-icon>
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
        compact
        ?readonly=${this.readonly}
        @voltgate-change=${this.onForm}
      ></voltgate-form>
      ${this.renderEffect()}
    </div>`;
  }

  /** „→ Lädt 03:00–04:45 · …“; mit geplanten Zeiten in der Farbe der Strategie, ohne Ergebnis keine Zeile */
  private renderEffect() {
    const { text, active } = this.effect();
    if (text === NO_RESULT) return nothing;
    const color = active ? `color: ${this.color}` : "";
    return html`<span class="effect" style=${color} data-testid="strategy-effect">${text}</span>`;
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

  /** Wirkungszeile aus den Slots dieser Strategie; `active` mit geplanten Zeiten */
  private effect(): { text: string; active: boolean } {
    if (!this.body.enabled) return { text: t(`${NS}.effect.off`), active: false };
    const entry = this.entry();
    if (!entry || entry.state !== "ok" || !this.outlook) return { text: NO_RESULT, active: false };
    const stats = statsOf(this.outlook, timezone(), this.strategy.key);
    return { text: effectText(stats, t, store.i18n.locale), active: stats.verb !== null };
  }

  private entry() {
    return this.outlook?.strategies.find((each) => each.key === this.strategy.key);
  }

  private readonly onOpen = () => {
    const detail = { key: this.strategy.key, open: !this.expanded };
    this.dispatchEvent(new CustomEvent("voltgate-row-open", { detail, bubbles: true }));
  };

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
