// Popup „Verhalten im Modus Smart“ aus „Favoriten & Aktiv“ (Entwurf im Plan vom 22.12.2026): Modus
// und Raum, Begründung jetzt, Hinweis bei festem Modus bzw. Handschaltung, je Strategie ihr Zeitplan,
// die Einschaltschwelle bei PV-Überschuss und unten der Link zur Geräteseite. Ohne Erlaubnis nur der
// Hinweis mit Schloss. Lädt `GET /api/v1/assets/<id>/outlook` beim Öffnen und, solange es offen ist,
// jede Minute (Zeit der Anlage aus dem Thema `control`) neu.
import type { AssetOutlook, ControlSummary, OutlookStrategy } from "@voltgate/sdk/schema";
import { apiErrorText, LiveController, type ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import type { RowAsset } from "./favorites-model.js";
import {
  batteryText,
  linkKey,
  modeHint,
  modeLine,
  nextRun,
  nextRunText,
  strategyLine,
  switchingText,
  thresholdText,
  timelineLabel,
  type TextEnv,
} from "./outlook-model.js";
import "./outlook-timeline.js";

/** Neu laden, sobald die Anlage so viel weiter ist als beim letzten Laden */
export const OUTLOOK_RELOAD_MS = 60_000;
const NS = "view-overview.outlook";

export class OutlookDialog extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    asset: { attribute: false },
    room: { type: String },
    compact: { type: Boolean },
    outlook: { state: true },
    error: { state: true },
  };
  declare ctx: ViewContext;
  declare asset: RowAsset;
  /** Name des Raums, leer ohne Raum */
  declare room: string;
  /** Telefon: Vollbild-Sheet */
  declare compact: boolean;
  declare outlook: AssetOutlook | null;
  declare error: string;
  /** Zeit der Anlage beim letzten Laden, `null` bis zum ersten Zyklus */
  private loadedAt: number | null = null;
  private loading = false;
  private readonly control = new LiveController<ControlSummary | null>(this, {
    topic: "control",
    ctx: () => this.ctx,
  });

  static override styles = css`
    p {
      margin: 0 0 var(--voltgate-space-3);
    }
    .meta,
    .muted {
      color: var(--voltgate-color-muted);
    }
    .reason {
      display: flex;
      gap: var(--voltgate-space-2);
      align-items: flex-start;
    }
    .reason voltgate-icon {
      flex: none;
      margin-top: var(--voltgate-space-0-5);
      color: var(--voltgate-color-muted);
    }
    h3 {
      margin: var(--voltgate-space-4) 0 var(--voltgate-space-1);
      font-size: var(--voltgate-font-size-label);
      font-weight: var(--voltgate-font-weight-bold);
    }
    h3 + p {
      color: var(--voltgate-color-muted);
    }
    .next {
      font-weight: var(--voltgate-font-weight-bold);
    }
    .error {
      color: var(--voltgate-color-danger);
    }
  `;

  constructor() {
    super();
    this.room = "";
    this.compact = false;
    this.outlook = null;
    this.error = "";
  }

  /** Beim Öffnen bzw. anderem Gerät laden, danach im Takt des Themas `control` */
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("asset")) {
      this.outlook = null;
      void this.load();
      return;
    }
    const ts = this.control.value?.ts;
    if (ts === undefined || this.loading) return;
    if (this.loadedAt === null) this.loadedAt = ts;
    else if (ts - this.loadedAt >= OUTLOOK_RELOAD_MS) void this.load();
  }

  /** Fehlergrenze des Ladens: Meldung im Dialog, der letzte Stand bleibt */
  private async load(): Promise<void> {
    this.loading = true;
    this.loadedAt = this.control.value?.ts ?? null;
    try {
      this.outlook = await this.ctx.api<AssetOutlook>(`/api/v1/assets/${this.asset.id}/outlook`);
      this.error = "";
    } catch (err) {
      this.error = apiErrorText(this.ctx.t, err);
    } finally {
      this.loading = false;
    }
  }

  override render() {
    return html`<voltgate-dialog
      open
      ?full=${this.compact}
      width="520"
      heading=${this.asset.name}
      data-testid="outlook"
    >
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.outlook ? this.renderOutlook(this.outlook) : this.renderLoading()}
      <voltgate-button
        slot="actions"
        variant="link"
        data-testid="outlook-link"
        @click=${() => this.openDevice()}
        >${this.ctx.t(linkKey(this.admin()))}</voltgate-button
      >
    </voltgate-dialog>`;
  }

  /** Schließt das Popup vor dem Wechsel, damit es beim Zurückkehren nicht wieder offen ist */
  private openDevice(): void {
    this.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
    this.ctx.navigate(`/devices/${this.asset.id}`);
  }

  private admin(): boolean {
    return this.ctx.session().scope === "admin";
  }

  private env(): TextEnv {
    return { t: this.ctx.t, locale: this.ctx.locale(), timezone: this.ctx.timezone() };
  }

  private renderLoading() {
    return this.error ? nothing : html`<p class="muted">${this.ctx.t(`${NS}.loading`)}</p>`;
  }

  private renderOutlook(outlook: AssetOutlook) {
    const line = modeLine(outlook, this.room || null, this.ctx.t);
    return html`${line ? html`<p class="meta" data-testid="outlook-mode">${line}</p>` : nothing}
    ${outlook.switching === "allowed" ? this.renderAllowed(outlook) : this.renderLocked(outlook)}`;
  }

  /** Ohne Erlaubnis bzw. Schaltfunktion: Hinweis mit Schloss, für Admins mit dem Weg dorthin */
  private renderLocked(outlook: AssetOutlook) {
    const note = switchingText(outlook, this.admin(), this.ctx.t);
    if (!note) return nothing;
    return html`<voltgate-lock-note heading=${note.heading} data-testid="outlook-locked"
      >${note.text}</voltgate-lock-note
    >`;
  }

  private renderAllowed(outlook: AssetOutlook) {
    const consumer = outlook.function === "consumer";
    const hint = consumer ? modeHint(outlook, this.env()) : null;
    return html`${this.renderReason(outlook)}
    ${hint ? html`<p data-testid="outlook-hint">${hint}</p>` : nothing} ${this.renderNext(outlook)}
    ${outlook.strategies.map((strategy) => this.renderStrategy(outlook, strategy))}
    ${consumer ? this.renderThreshold(outlook) : nothing}`;
  }

  /** „ⓘ Wartet auf Überschuss …“; beim Speicher der Modus der Strategie bzw. der Normalbetrieb */
  private renderReason(outlook: AssetOutlook) {
    const { t } = this.ctx;
    const reason = outlook.function === "storage" ? batteryText(outlook, t) : outlook.reason;
    if (!reason) return nothing;
    const text = typeof reason === "string" ? reason : t(reason.key, reason.params);
    return html`<p class="reason" data-testid="outlook-reason">
      <voltgate-icon name="info" size="15"></voltgate-icon><span>${text}</span>
    </p>`;
  }

  /** „Nächster Lauf: heute 23:15 · Strompreis“ über den Strategien */
  private renderNext(outlook: AssetOutlook) {
    const run = nextRun(outlook.strategies, outlook.from);
    if (!run) return nothing;
    return html`<p class="next" data-testid="outlook-next">
      ${nextRunText(run, outlook.from, this.env())}
    </p>`;
  }

  /** Name der Strategie, darunter ihr Hinweis bzw. „Kein Zeitplan“ und die Zeitleiste */
  private renderStrategy(outlook: AssetOutlook, strategy: OutlookStrategy) {
    const line = strategyLine(strategy, this.ctx.t);
    return html`<section data-testid="outlook-strategy" data-key=${strategy.key}>
      <h3>${this.ctx.t(strategy.name)}</h3>
      ${line ? html`<p>${line}</p>` : nothing}
      ${strategy.slots.length > 0 ? this.renderTimeline(outlook, strategy) : nothing}
    </section>`;
  }

  private renderTimeline(outlook: AssetOutlook, strategy: OutlookStrategy) {
    return html`<view-overview-outlook-timeline
      .from=${outlook.from}
      .to=${outlook.to}
      .slots=${strategy.slots}
      timezone=${this.ctx.timezone()}
      label=${timelineLabel(strategy, this.env())}
      now-label=${this.ctx.t(`${NS}.now`)}
    ></view-overview-outlook-timeline>`;
  }

  /** „PV-Überschuss: Schaltet ein ab …“ */
  private renderThreshold(outlook: AssetOutlook) {
    if (!outlook.threshold) return nothing;
    return html`<h3>${this.ctx.t(`${NS}.surplus`)}</h3>
      <p data-testid="outlook-threshold">${thresholdText(outlook.threshold, this.env())}</p>`;
  }
}

if (!customElements.get("view-overview-outlook"))
  customElements.define("view-overview-outlook", OutlookDialog);
