// Karte „Regelung“: Schattenbetrieb (`dryRun`) als Schalter (Ausschalten mit Bestätigung, seit/beendet),
// Kennzahlen als Liste und „Bearbeiten“ im Dialog mit dem Formular der Regelung (ohne Schattenbetrieb)
import type { ControlSettings, ShadowStatus, SystemHealth } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import "./control-dialog.js";

/** Nach einem Neustart schaltet die Regelung erst nach so vielen Zyklen (→ ADR-015, `STARTUP_CYCLES`) */
const STARTUP_CYCLES = 2;

export class ControlCard extends LitElement {
  static override properties = {
    settings: { state: true },
    health: { state: true },
    shadow: { state: true },
    editing: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      dl.dl {
        margin-top: var(--voltgate-space-2);
      }
    `,
  ];
  declare settings: ControlSettings | undefined;
  declare health: SystemHealth | undefined;
  declare shadow: ShadowStatus | undefined;
  declare editing: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { settings: undefined, health: undefined, shadow: undefined });
    Object.assign(this, { editing: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, () => this.load());
  }

  override render() {
    const settings = this.settings;
    return html`<voltgate-card heading=${t("shell.control.title")} data-testid="control">
      <voltgate-button slot="actions" size="sm" ?disabled=${!settings} @click=${this.edit}
        >${t("shell.control.edit")}</voltgate-button
      >
      ${settings ? this.renderBody(settings) : html`<p class="hint">${t("shell.loading")}</p>`}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-control-dialog
        ?open=${this.editing}
        .settings=${settings}
        @voltgate-close=${() => (this.editing = false)}
        @saved=${(e: CustomEvent<ControlSettings>) => this.onSaved(e.detail)}
      ></voltgate-control-dialog>
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </voltgate-card>`;
  }

  private renderBody(settings: ControlSettings) {
    return html`<div class="li">
        <voltgate-toggle
          label=${t("core.control.field.dryRun")}
          .checked=${live(settings.dryRun)}
          @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) =>
            void guarded(this, () => this.setDryRun(e.detail.checked))}
        ></voltgate-toggle>
        <div class="t">
          <span class="name">${t("core.control.field.dryRun")}</span>
          <small data-testid="shadow">${this.shadowText()}</small>
        </div>
      </div>
      ${this.renderFacts(settings)}`;
  }

  /** Zyklus, Ohne Netzwerte, Nach Neustart, Handschaltung (Standard) */
  private renderFacts(settings: ControlSettings) {
    const rows: [string, string][] = [
      ["cycle", this.cycleText(settings)],
      ["stale", t("shell.control.facts.staleValue", { seconds: settings.holdAfterStale })],
      ["startup", t("shell.control.facts.startupValue", { count: STARTUP_CYCLES })],
      ["manual", t("shell.control.facts.manualValue")],
    ];
    return html`<dl class="dl">
      ${rows.map(
        ([key, value]) =>
          html`<dt>${t(`shell.control.facts.${key}`)}</dt>
            <dd data-testid=${`fact-${key}`}>${value}</dd>`,
      )}
    </dl>`;
  }

  /** „10 s · letzte Dauer 38 ms“, dazu übersprungene Zyklen */
  private cycleText(settings: ControlSettings): string {
    const cycle = this.health?.cycle;
    const duration = cycle?.durationMs ?? null;
    const parts = [t("shell.control.facts.cycleValue", { seconds: settings.cycleInterval })];
    if (duration !== null) parts.push(t("shell.control.facts.duration", { ms: duration }));
    if (cycle?.skipped) parts.push(t("shell.control.facts.skipped", { count: cycle.skipped }));
    return parts.join(" · ");
  }

  /** Hilfe plus „Schattenbetrieb seit … / beendet am …“ */
  private shadowText(): string {
    const help = t("core.control.field.dryRunHelp");
    const shadow = this.shadow;
    const date = (ms: number) => new Date(ms).toLocaleDateString(store.i18n.locale);
    if (shadow?.since !== null && shadow?.since !== undefined)
      return `${help}. ${t("shell.control.shadowSince", { date: date(shadow.since) })}`;
    if (shadow?.endedAt)
      return `${help}. ${t("shell.control.shadowEnded", { date: date(shadow.endedAt) })}`;
    return `${help}.`;
  }

  private readonly edit = () => {
    this.editing = true;
  };

  private onSaved(settings: ControlSettings): void {
    this.settings = settings;
    this.editing = false;
  }

  /** Ausschalten nur nach Bestätigung: Danach schaltet die Regelung echte Geräte */
  private async setDryRun(dryRun: boolean): Promise<void> {
    if (!dryRun && !(await this.confirmLive())) {
      this.requestUpdate();
      return;
    }
    const body = { dryRun };
    this.settings = await api<ControlSettings>("/api/v1/control/settings", { method: "PUT", body });
    this.shadow = await api<ShadowStatus>("/api/v1/control/shadow");
  }

  private confirmLive(): Promise<boolean> {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog.ask({
      heading: t("shell.control.endDryRunTitle"),
      body: t("shell.control.endDryRunBody"),
      confirm: t("shell.control.endDryRun"),
    });
  }

  private async load(): Promise<void> {
    const [settings, health, shadow] = await Promise.all([
      api<ControlSettings>("/api/v1/control/settings"),
      api<SystemHealth>("/api/v1/system/health"),
      api<ShadowStatus>("/api/v1/control/shadow"),
    ]);
    Object.assign(this, { settings, health, shadow });
  }
}

customElements.define("voltgate-control-card", ControlCard);
