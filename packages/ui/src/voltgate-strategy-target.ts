// Ziel einer Strategie bearbeiten (Slots `consumer.actions` und `storage.actions`): Kurzinfo über den
// Standard-Slot, Schalter „aktiv“ und Formular aus dem Config-Schema. Mit `readonly` nur die Kurzinfo
// und ein Hinweis mit Schloss. Meldet das geladene bzw. gespeicherte Ziel als Ereignis `strategy-target`.
import type { Site, StrategyTarget } from "@voltgate/sdk/schema";
import { apiErrorText, type ViewApiError, type ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";
import { defineElement } from "./define.js";
import { uiTexts } from "./texts.js";
import "./voltgate-lock-note.js";
import type { NodeOption } from "./form-controls.js";
import type { FormErrors, VoltgateForm } from "./voltgate-form.js";

export class VoltgateStrategyTarget extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    strategy: { type: String },
    node: { type: String },
    heading: { type: String },
    readonly: { type: Boolean },
    target: { state: true },
    enabled: { state: true },
    nodes: { state: true },
    errors: { state: true },
    error: { state: true },
    saved: { state: true },
  };
  declare ctx: ViewContext;
  /** `<addon>/<strategie>` */
  declare strategy: string;
  declare node: string;
  declare heading: string;
  /** Nur lesen (z. B. `!ctx.canSetTarget(node)`): ohne Schalter, Formular und „Speichern“ */
  declare readonly: boolean;
  declare target: StrategyTarget | undefined;
  declare enabled: boolean;
  declare nodes: NodeOption[];
  declare errors: FormErrors;
  declare error: string;
  declare saved: boolean;

  static override styles = css`
    :host {
      display: block;
    }
    .stack {
      display: grid;
      gap: var(--voltgate-space-3);
    }
    .toggle {
      display: flex;
      gap: var(--voltgate-space-2);
      align-items: center;
    }
    .error {
      color: var(--voltgate-color-danger);
    }
    .success {
      color: var(--voltgate-color-success);
    }
  `;

  constructor() {
    super();
    this.strategy = "";
    this.node = "";
    this.heading = "";
    this.readonly = false;
    this.target = undefined;
    this.enabled = false;
    this.nodes = [];
    this.errors = {};
    this.error = "";
    this.saved = false;
  }

  protected override willUpdate(changed: Map<PropertyKey, unknown>): void {
    const keyChanged = changed.has("strategy") || changed.has("node");
    if (keyChanged && this.ctx && this.strategy && this.node) void this.load();
  }

  override render() {
    if (!this.target) return this.renderMessages();
    if (this.readonly) return this.renderReadonly();
    const t = this.ctx.t;
    return html`<voltgate-card heading=${this.heading}>
      <div class="stack">
        <slot></slot>
        <label class="toggle">
          <input type="checkbox" .checked=${this.enabled} @change=${this.toggle} />
          ${t("core.strategy.enabled")}
        </label>
        ${this.enabled ? this.renderForm(this.target) : nothing}
        <voltgate-button variant="primary" @click=${this.save}
          >${t("core.strategy.save")}</voltgate-button
        >
        ${this.renderMessages()}
      </div>
    </voltgate-card>`;
  }

  private renderReadonly() {
    return html`<voltgate-card heading=${this.heading}>
      <div class="stack">
        <slot></slot>
        <voltgate-lock-note data-testid="readonly">${uiTexts().readOnly}</voltgate-lock-note>
      </div>
    </voltgate-card>`;
  }

  private renderForm(target: StrategyTarget) {
    return html`<voltgate-form
      .schema=${target.schema}
      .values=${target.config}
      .errors=${this.errors}
      .nodes=${this.nodes}
      .t=${this.ctx.t}
      @voltgate-change=${() => (this.saved = false)}
    ></voltgate-form>`;
  }

  private renderMessages() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    if (!this.saved) return nothing;
    return html`<p class="success" role="status">${this.ctx.t("core.strategy.saved")}</p>`;
  }

  private readonly toggle = (event: Event) => {
    this.enabled = (event.target as HTMLInputElement).checked;
    this.saved = false;
  };

  private async load(): Promise<void> {
    await this.run(async () => {
      const [target, site] = await Promise.all([
        this.ctx.api<StrategyTarget>(this.path()),
        this.ctx.api<Site>("/api/v1/site"),
      ]);
      this.nodes = site.nodes.map((node) => ({
        value: node.id,
        label: node.name,
        type: node.type,
      }));
      this.apply(target);
    });
  }

  private readonly save = async () => {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (form && !form.validate()) return;
    await this.run(async () => {
      const config = form?.value ?? this.target?.config ?? {};
      const body = { enabled: this.enabled, config };
      this.apply(await this.ctx.api<StrategyTarget>(this.path(), { method: "PUT", body }));
      this.errors = {};
      this.saved = true;
    });
  };

  private apply(target: StrategyTarget): void {
    this.target = target;
    this.enabled = target.enabled;
    this.dispatchEvent(new CustomEvent("strategy-target", { detail: target, bubbles: true }));
  }

  private path(): string {
    const [addon = "", id = ""] = this.strategy.split("/");
    const parts = [addon, id, "targets", this.node].map(encodeURIComponent);
    return `/api/v1/strategies/${parts.join("/")}`;
  }

  /** Fehlergrenze; `settings-invalid` markiert die Felder */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      await action();
    } catch (err) {
      const { code, details } = err as Partial<ViewApiError>;
      if (code === "settings-invalid") this.errors = (details?.fields ?? {}) as FormErrors;
      this.error = apiErrorText(this.ctx.t, err);
    }
  }
}

defineElement("voltgate-strategy-target", VoltgateStrategyTarget);
