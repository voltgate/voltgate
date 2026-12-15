// Seite „Übersicht“: Energiefluss aus `site.live`, darunter die Karten des Slots `dashboard.card`;
// im Probelauf ein Hinweis auf den Schattenbetrieb mit Link zur Checkliste für den Umstieg
import type { ControlSummary, ShadowStatus, SiteLive } from "@voltgate/sdk/schema";
import { apiErrorText, LiveController, type ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing } from "lit";
import "../flow.js";

export class OverviewPage extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    shadow: { state: true },
    shadowError: { state: true },
  };
  declare ctx: ViewContext;
  declare shadow: ShadowStatus | null;
  declare shadowError: string;
  private loadingShadow = false;
  private readonly live = new LiveController<SiteLive>(this, {
    topic: "site.live",
    ctx: () => this.ctx,
  });
  private readonly control = new LiveController<ControlSummary | null>(this, {
    topic: "control",
    ctx: () => this.ctx,
  });
  private offEnv: (() => void) | undefined;

  static override styles = css`
    :host {
      display: grid;
      gap: var(--voltgate-space-4);
    }
    p {
      margin: 0 0 var(--voltgate-space-3);
      color: var(--voltgate-color-muted);
    }
    .shadow {
      display: block;
      margin-top: var(--voltgate-space-1);
      font-size: var(--voltgate-font-size-sm);
    }
    a {
      color: var(--voltgate-color-primary);
    }
  `;

  constructor() {
    super();
    this.shadow = null;
    this.shadowError = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.offEnv = this.ctx.onEnvChange(() => this.requestUpdate());
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.offEnv?.();
  }

  override render() {
    const { t } = this.ctx;
    return html`${this.renderPause()} ${this.renderDryRun()}
      <voltgate-card heading=${t("view-overview.flow")}>
        ${this.hasGrid() ? this.renderFlow() : this.renderEmpty()}
      </voltgate-card>
      <voltgate-slot name="dashboard.card"></voltgate-slot>`;
  }

  /** Schattenbetrieb neu laden, wenn der Probelauf ein- oder ausgeschaltet wurde */
  protected override willUpdate(): void {
    const dryRun = this.control.value?.dryRun;
    if (dryRun === undefined || dryRun === this.shadow?.dryRun || this.loadingShadow) return;
    if (this.shadowError === "") void this.loadShadow();
  }

  /** Banner, solange die Regelung keine Befehle sendet */
  private renderDryRun() {
    if (!this.control.value?.dryRun) return nothing;
    return html`<voltgate-banner variant="warning" data-testid="dry-run-banner"
      >${this.ctx.t("view-overview.dryRun")} ${this.renderShadow()}</voltgate-banner
    >`;
  }

  /** „Schattenbetrieb seit N Tagen, Entscheidungen: X“ und Link zur Checkliste */
  private renderShadow() {
    if (this.shadowError) return html`<span class="shadow">${this.shadowError}</span>`;
    if (!this.shadow?.dryRun) return nothing;
    const { days, decisions, guide } = this.shadow;
    return html`<span class="shadow" data-testid="shadow"
      >${this.ctx.t("view-overview.shadow", { days, decisions })} ·
      <a href=${guide} target="_blank" rel="noopener noreferrer"
        >${this.ctx.t("view-overview.guide")}</a
      ></span
    >`;
  }

  private async loadShadow(): Promise<void> {
    this.loadingShadow = true;
    try {
      this.shadow = await this.ctx.api<ShadowStatus>("/api/v1/control/shadow");
    } catch (err) {
      this.shadowError = apiErrorText(this.ctx.t, err);
    } finally {
      this.loadingShadow = false;
    }
  }

  /** Banner „Regelung pausiert: <Gerät> seit <Alter> ohne Daten“ (fehlender Netzwert) */
  private renderPause() {
    const pause = this.control.value?.pause;
    if (pause?.key !== "core.reason.gridStale") return nothing;
    return html`<voltgate-banner variant="danger" data-testid="pause-banner"
      >${this.ctx.t(pause.key, pause.params)}</voltgate-banner
    >`;
  }

  private hasGrid(): boolean {
    return this.live.value?.nodes.some((node) => node.type === "grid") ?? false;
  }

  private renderFlow() {
    return html`<view-overview-flow
      .live=${this.live.value}
      .t=${this.ctx.t}
      locale=${this.ctx.locale()}
    ></view-overview-flow>`;
  }

  private renderEmpty() {
    return html`<p data-testid="no-site">${this.ctx.t("view-overview.noSite")}</p>
      <voltgate-button @click=${() => this.ctx.navigate("/a/view-site")}
        >${this.ctx.t("view-overview.setupSite")}</voltgate-button
      >`;
  }
}

customElements.define("view-overview-page", OverviewPage);
