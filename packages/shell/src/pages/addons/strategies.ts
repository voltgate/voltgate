// Reiter „Strategien“: Reihenfolge der Strategien aktiver Addons (Priorität bei widersprüchlichen
// Vorgaben, Drag-and-Drop) mit Schalter „Addon aktiv“; inaktive Strategie-Addons stehen darunter
import type { AddonInfo, StrategyInfo, StrategyList } from "@voltgate/sdk/schema";
import type { ReorderDetail } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { guarded, guardedOnce, type GuardOptions } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import { reloadEvent, replaceEvent, setAddonEnabled } from "./addon-actions.js";
import { cardStyles } from "../../card-styles.js";

export class AddonsStrategies extends LitElement {
  static override properties = {
    addons: { attribute: false },
    strategies: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .nr {
        display: flex;
        align-items: center;
        justify-content: center;
        flex: none;
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: var(--voltgate-color-tint-primary);
        color: var(--voltgate-color-primary);
        font-size: var(--voltgate-font-size-hint);
        font-weight: 600;
      }
      .li.inactive {
        /* Griff (18 px) mit Innenabstand und Abstand, wie bei den aktiven Zeilen */
        padding-left: calc(18px + 3 * var(--voltgate-space-2));
      }
    `,
  ];
  declare addons: AddonInfo[];
  declare strategies: StrategyInfo[] | undefined;
  /** Ein Addon wird geschaltet */
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.addons = [];
    this.strategies = undefined;
    this.busy = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, () => this.load(), this.reloadOnError);
  }

  override render() {
    const strategies = this.strategies ?? [];
    const inactive = this.addons.filter((a) => !a.enabled && a.strategies.length > 0);
    const empty = strategies.length === 0 && inactive.length === 0;
    return html`<div class="stack">
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-card heading=${t("shell.strategies.title")} data-testid="strategies">
        ${empty ? html`<p class="hint">${t("shell.strategies.empty")}</p>` : nothing}
        ${strategies.length ? this.renderList(strategies) : nothing}
        <div class="list">${inactive.map((addon) => this.renderInactive(addon))}</div>
      </voltgate-card>
      <p class="note">
        <voltgate-icon name="info" size="16"></voltgate-icon>
        <span>${t("shell.strategies.hint")}</span>
      </p>
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </div>`;
  }

  private renderList(strategies: StrategyInfo[]) {
    return html`<voltgate-sortable-list
      handle-label=${t("shell.strategies.move")}
      .items=${strategies}
      .keyOf=${(strategy: StrategyInfo) => strategy.key}
      .renderItem=${(strategy: StrategyInfo) => this.renderStrategy(strategy)}
      @voltgate-reorder=${(e: CustomEvent<ReorderDetail>) => this.reorder(e.detail.order)}
    ></voltgate-sortable-list>`;
  }

  /** Nummer, Name, „N Ziele aktiv“ bzw. „Addon läuft nicht“, Schalter des Addons */
  private renderStrategy(strategy: StrategyInfo) {
    const addon = this.addons.find((a) => a.id === strategy.addon);
    const targets = t("shell.strategies.targets", { count: strategy.enabledTargets.length });
    return html`<div class="li" data-strategy=${strategy.key}>
      <span class="nr">${strategy.priority}</span>
      <div class="t">
        <span class="name">${t(strategy.name)}</span>
        <small>${strategy.running ? targets : t("shell.strategies.stopped")}</small>
      </div>
      ${addon ? this.renderSwitch(addon) : nothing}
    </div>`;
  }

  private renderInactive(addon: AddonInfo) {
    return html`<div class="li inactive" data-addon=${addon.id}>
      <div class="t">
        <span class="name">${t(addon.name)}</span>
        <small>${t("shell.strategies.inactive")}</small>
      </div>
      ${this.renderSwitch(addon)}
    </div>`;
  }

  private renderSwitch(addon: AddonInfo) {
    return html`<voltgate-toggle
      label=${t("shell.strategies.enabled", { name: t(addon.name) })}
      .checked=${live(addon.enabled)}
      ?disabled=${this.busy}
      @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) =>
        void guardedOnce(this, () => this.toggle(addon, e.detail.checked), this.reloadOnError)}
    ></voltgate-toggle>`;
  }

  /** Ohne Sperre: Jede Anfrage enthält die ganze Reihenfolge, die Liste zeigt die neue schon */
  private reorder(order: string[]): void {
    void guarded(
      this,
      async () => {
        const init = { method: "PUT" as const, body: { order } };
        this.strategies = (await api<StrategyList>("/api/v1/strategies/order", init)).strategies;
      },
      this.reloadOnError,
    );
  }

  /** Addon an- bzw. ausschalten (mit Bestätigung der Berechtigungen), dann die Liste neu laden */
  private async toggle(addon: AddonInfo, enabled: boolean): Promise<void> {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    const updated = await setAddonEnabled(dialog, addon, enabled);
    if (updated) this.dispatchEvent(replaceEvent(updated));
    else this.requestUpdate();
    await this.load();
  }

  private async load(): Promise<void> {
    this.strategies = (await api<StrategyList>("/api/v1/strategies")).strategies;
  }

  /** Nach einem Fehler lädt die Seite die Addons neu */
  private readonly reloadOnError: GuardOptions = {
    onError: () => this.dispatchEvent(reloadEvent()),
  };
}

customElements.define("voltgate-addons-strategies", AddonsStrategies);
