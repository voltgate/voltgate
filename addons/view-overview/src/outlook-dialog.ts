// Popup „Verhalten im Modus Smart“ aus „Favoriten & Aktiv“: im Kopf Symbol, Name, Raum mit aktueller
// Leistung und der Modus als Pille (`outlook-head.ts`, live aus der Karte), darunter Begründung jetzt,
// Hinweis bei festem Modus bzw. Handschaltung, je Strategie ihr Zeitplan, die Einschaltschwelle bei
// PV-Überschuss und unten der Link zur Geräteseite. Den Inhalt eines Speichers zeichnet
// `outlook-storage.ts`. Ohne Erlaubnis nur der Hinweis mit Schloss. Beim ersten Laden steht ein
// Platzhalter; schlägt ein Laden fehl, bleibt der letzte Stand gedämpft unter der Meldung stehen. Lädt `GET /api/v1/assets/<id>/outlook` beim Öffnen und, solange es offen ist,
// jede Minute (Zeit der Anlage aus dem Thema `control`) neu.
import type { AssetOutlook, ConsumerStatus, ControlSummary, LiveNode } from "@voltgate/sdk/schema";
import { apiErrorText, LiveController, timeOfDay, type ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import type { RowAsset } from "./favorites-model.js";
import { headOf, isStorageStale, type Head } from "./outlook-head.js";
import {
  linkKey,
  modeHint,
  nextRun,
  nextRunText,
  switchingText,
  thresholdText,
  type TextEnv,
} from "./outlook-model.js";
import { sourceText } from "./outlook-storage-model.js";
import "./outlook-storage.js";
import { sectionStyles, strategySection } from "./outlook-strategy.js";

/** Neu laden, sobald die Anlage so viel weiter ist als beim letzten Laden */
export const OUTLOOK_RELOAD_MS = 60_000;
const NS = "view-overview.outlook";

export class OutlookDialog extends LitElement {
  static override properties = {
    ctx: { attribute: false },
    asset: { attribute: false },
    node: { attribute: false },
    consumer: { attribute: false },
    icon: { type: String },
    room: { type: String },
    outlook: { state: true },
    error: { state: true },
  };
  declare ctx: ViewContext;
  /** Gerät; eine neue Referenz lädt den Ausblick neu */
  declare asset: RowAsset;
  /** Live-Werte und Zustand der Regelung aus der Karte */
  declare node: LiveNode | undefined;
  declare consumer: ConsumerStatus | undefined;
  /** Symbol wie in der Zeile der Karte */
  declare icon: string;
  /** Name des Raums, leer ohne Raum */
  declare room: string;
  declare outlook: AssetOutlook | null;
  declare error: string;
  /** Zeit der Anlage beim letzten Laden, `null` bis zum ersten Zyklus */
  private loadedAt: number | null = null;
  private loading = false;
  private readonly control = new LiveController<ControlSummary | null>(this, {
    topic: "control",
    ctx: () => this.ctx,
  });

  static override styles = [
    sectionStyles,
    css`
      .tile {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 40px;
        border-radius: var(--voltgate-radius-md);
        background: var(--voltgate-color-consumer-subtle);
        color: var(--voltgate-color-consumer);
      }
      .tile.storage {
        background: var(--voltgate-color-success-subtle);
        color: var(--voltgate-color-battery);
      }
      .tile.stale {
        background: var(--voltgate-color-neutral-subtle);
        color: var(--voltgate-color-muted);
      }
      .foot {
        display: flex;
        flex: 1;
        align-items: center;
        justify-content: space-between;
        gap: var(--voltgate-space-3);
        min-width: 0;
        padding-top: var(--voltgate-space-1-5);
        border-top: 1px solid var(--voltgate-color-divider);
      }
      .source {
        min-width: 0;
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-hint);
      }
      .foot voltgate-button {
        flex: none;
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
      .next {
        font-weight: var(--voltgate-font-weight-bold);
      }
      voltgate-banner {
        margin-bottom: var(--voltgate-space-4);
      }
      .old {
        opacity: 0.6;
      }
      .placeholder {
        display: grid;
        gap: var(--voltgate-space-4);
      }
      .placeholder div {
        border-radius: var(--voltgate-radius-control);
        background: var(--voltgate-color-neutral-subtle);
        animation: pulse 1.6s ease-in-out infinite;
      }
      .placeholder .title {
        width: 88%;
        height: 26px;
      }
      .placeholder .chart {
        height: 205px;
      }
      .placeholder .values {
        width: 80%;
        height: 36px;
      }
      @keyframes pulse {
        50% {
          opacity: 0.5;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .placeholder div {
          animation: none;
        }
      }
    `,
  ];

  constructor() {
    super();
    this.icon = "";
    this.room = "";
    this.outlook = null;
    this.error = "";
  }

  /** Beim Öffnen bzw. anderem Gerät laden, danach im Takt des Themas `control` */
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("asset")) {
      this.outlook = null;
      this.error = "";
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
    return html`<voltgate-dialog open width="520" heading=${this.asset.name} data-testid="outlook">
      ${this.renderHead()} ${this.error ? this.renderError() : nothing}
      ${this.outlook ? this.renderOutlook(this.outlook) : this.renderLoading()} ${this.renderFoot()}
    </voltgate-dialog>`;
  }

  /** Symbol, Unterzeile und Pille in den Slots des Dialogs */
  private renderHead() {
    const { asset, node, outlook } = this;
    const { sub, pill } = headOf(this.headInput(), this.env());
    const tone = isStorageStale({ asset, node }) ? "stale" : asset.function;
    return html`<span slot="icon" class="tile ${tone}"
        ><voltgate-icon name=${this.icon} size="20"></voltgate-icon
      ></span>
      ${sub ? html`<span slot="subheading" data-testid="outlook-sub">${sub}</span>` : nothing}
      ${outlook && pill ? this.renderPill(pill) : nothing}`;
  }

  private headInput() {
    const { outlook, asset, node, consumer, room } = this;
    return { outlook, asset, node, consumer, room, pause: this.control.value?.pause ?? null };
  }

  private renderPill({ text, variant }: NonNullable<Head["pill"]>) {
    return html`<voltgate-badge slot="status" variant=${variant} data-testid="outlook-status"
      >${text}</voltgate-badge
    >`;
  }

  /** Links der Name der Strategie, rechts der Link zur Geräteseite */
  private renderFoot() {
    return html`<div slot="actions" class="foot">
      <span class="source" data-testid="outlook-source">${this.source()}</span>
      <voltgate-button variant="link" data-testid="outlook-link" @click=${() => this.openDevice()}
        >${this.ctx.t(linkKey(this.admin()))}</voltgate-button
      >
    </div>`;
  }

  /** Beim Speicher der Name der Strategie bzw. die Zahl der aktiven */
  private source(): string {
    const { outlook } = this;
    return outlook?.function === "storage" ? sourceText(outlook, this.ctx.t) : "";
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

  /** Platzhalter in der Form des Inhalts, für Verbraucher kürzer */
  private renderLoading() {
    if (this.error) return nothing;
    const blocks =
      this.asset.function === "storage" ? ["title", "chart", "values"] : ["title", "values"];
    return html`<div
      class="placeholder"
      role="status"
      aria-label=${this.ctx.t(`${NS}.loading`)}
      data-testid="outlook-loading"
    >
      ${blocks.map((block) => html`<div class=${block}></div>`)}
    </div>`;
  }

  /** Meldung nach einem Fehler, mit letztem Stand auch dessen Uhrzeit */
  private renderError() {
    const { t } = this.ctx;
    const last = this.outlook && timeOfDay(this.outlook.from, this.ctx.timezone());
    return html`<voltgate-banner variant="danger" role="alert" data-testid="outlook-error">
      <voltgate-icon slot="icon" name="alert" size="16"></voltgate-icon>
      <b>${t(`${NS}.error.title`)}</b>
      <div>${this.error}</div>
      ${last ? html`<div>${t(`${NS}.error.last`, { time: last })}</div>` : nothing}
    </voltgate-banner>`;
  }

  /** Inhalt; der letzte Stand nach einem Fehler gedämpft und nicht bedienbar */
  private renderOutlook(outlook: AssetOutlook) {
    const old = this.error !== "";
    return html`<div class=${old ? "old" : ""} ?inert=${old} data-testid="outlook-content">
      ${outlook.function === "storage" ? this.renderStorage(outlook) : this.renderConsumer(outlook)}
    </div>`;
  }

  private renderConsumer(outlook: AssetOutlook) {
    return outlook.switching === "allowed"
      ? this.renderAllowed(outlook)
      : this.renderLocked(outlook);
  }

  /** Ohne Erlaubnis bzw. Schaltfunktion: Hinweis mit Schloss, für Admins mit dem Weg dorthin */
  private renderLocked(outlook: AssetOutlook) {
    const note = switchingText(outlook, this.admin(), this.ctx.t);
    if (!note) return nothing;
    return html`<voltgate-lock-note heading=${note.heading} data-testid="outlook-locked"
      >${note.text}</voltgate-lock-note
    >`;
  }

  /** Ladestand und Plan; ohne Schaltfunktion darunter der Hinweis mit Schloss */
  private renderStorage(outlook: AssetOutlook) {
    return html`<view-overview-outlook-storage
      .ctx=${this.ctx}
      .outlook=${outlook}
      .pause=${this.control.value?.pause ?? null}
      .node=${this.node}
      .device=${this.asset.device ?? null}
      .frozen=${this.error !== ""}
      >${this.renderLocked(outlook)}</view-overview-outlook-storage
    >`;
  }

  private renderAllowed(outlook: AssetOutlook) {
    const hint = modeHint(outlook, this.env());
    return html`${this.renderReason(outlook)}
    ${hint ? html`<p data-testid="outlook-hint">${hint}</p>` : nothing} ${this.renderNext(outlook)}
    ${outlook.strategies.map((strategy) => strategySection(outlook, strategy, this.env()))}
    ${this.renderThreshold(outlook)}`;
  }

  /** „ⓘ Wartet auf Überschuss …“ */
  private renderReason({ reason }: AssetOutlook) {
    if (!reason) return nothing;
    return html`<p class="reason" data-testid="outlook-reason">
      <voltgate-icon name="info" size="15"></voltgate-icon
      ><span>${this.ctx.t(reason.key, reason.params)}</span>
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

  /** „PV-Überschuss: Schaltet ein ab …“ */
  private renderThreshold(outlook: AssetOutlook) {
    if (!outlook.threshold) return nothing;
    const viewer = { consumer: this.consumer, admin: this.admin() };
    const text = thresholdText(outlook.threshold, viewer, this.env());
    return html`<h3>${this.ctx.t(`${NS}.surplus`)}</h3>
      <p data-testid="outlook-threshold">${text}</p>`;
  }
}

if (!customElements.get("view-overview-outlook"))
  customElements.define("view-overview-outlook", OutlookDialog);
