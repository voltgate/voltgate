// Karte „Benachrichtigungen“ im Gerätedetail (→ ADR-040): je Meldung „Aus“, „Nur einmal“ oder
// „Immer“, ohne Recht nur als Text; darunter, wann ein Verbraucher als fertig gilt, für den Admin mit
// „Bearbeiten“. Lädt neu, sobald der Core eine Änderung meldet: „Nur einmal“ springt nach der
// Meldung auf „Aus“.
import type {
  Asset,
  AssetNotifications,
  NotificationMode,
  NotificationRule,
  RunSettings,
} from "@voltgate/sdk/schema";
import { canSetNotification } from "@voltgate/sdk/view";
import type { VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { live } from "lit/directives/live.js";
import { currentSession } from "../../access.js";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded, guardedOnce } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { afterSnapshot, subscribe } from "../../ws.js";
import {
  detectionText,
  modeOptions,
  modeText,
  onceHint,
  runSchema,
  type RunDetection,
} from "./notifications-model.js";

const NS = "shell.devices.notifications";

const NOTIFICATION_STYLES = css`
  .rule {
    flex-wrap: wrap;
  }
  .detection {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--voltgate-space-3);
    padding-top: var(--voltgate-space-3);
    border-top: 1px solid var(--voltgate-color-divider);
  }
  .detection voltgate-button {
    flex: none;
  }
`;

export class DeviceNotificationsCard extends LitElement {
  static override properties = {
    asset: { attribute: false },
    info: { state: true },
    editing: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles, NOTIFICATION_STYLES];
  declare asset: Asset;
  declare info: AssetNotifications | undefined;
  declare editing: boolean;
  declare busy: boolean;
  declare error: string;
  private stop: (() => void) | undefined;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { info: undefined, editing: false, busy: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const reload = afterSnapshot(() => void this.load());
    this.stop = subscribe("notifications", (payload) => {
      const { asset } = payload as { asset: string | null };
      if (asset === null || asset === this.asset.id) reload(payload);
    });
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.stop?.();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("asset") && changed.get("asset")?.id !== this.asset.id) void this.load();
  }

  override render() {
    return html`<voltgate-card heading=${t(`${NS}.title`)} data-testid="notifications">
      ${this.info ? this.renderInfo(this.info) : this.renderLoading()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderLoading() {
    return this.error ? nothing : html`<p class="hint">${t("shell.loading")}</p>`;
  }

  private renderInfo(info: AssetNotifications) {
    return html`<div class="stack">
      <div class="list">${info.rules.map((rule) => this.renderRule(rule, info.running))}</div>
      ${info.run ? this.renderDetection(info.run) : nothing} ${this.renderDelivery(info)}
      ${this.editing && info.run ? this.renderEdit(info.run) : nothing}
    </div>`;
  }

  private renderRule({ kind, mode }: NotificationRule, running: boolean) {
    const label = t(`${NS}.kind.${kind}`);
    const hint = onceHint(kind, mode, running, t);
    return html`<div class="li rule" data-kind=${kind}>
      <span class="t">${label}${hint ? html`<small>${hint}</small>` : nothing}</span>
      ${
        canSetNotification(currentSession(), kind)
          ? this.renderSwitch({ kind, mode }, label)
          : html`<span class="muted" data-testid="mode">${modeText(mode, t)}</span>`
      }
    </div>`;
  }

  /** `live`: nach einem Fehler springt der Umschalter auf den gespeicherten Stand zurück */
  private renderSwitch({ kind, mode }: NotificationRule, label: string) {
    return html`<voltgate-mode-switch
      size="sm"
      label=${label}
      .options=${modeOptions(t)}
      .value=${live(mode)}
      @voltgate-change=${(e: CustomEvent<{ value: NotificationMode }>) =>
        void this.setMode({ kind, mode: e.detail.value })}
    ></voltgate-mode-switch>`;
  }

  private renderDetection(run: RunDetection) {
    return html`<div class="detection">
      <span class="muted" data-testid="detection">${detectionText(run, t, store.i18n.locale)}</span>
      ${
        currentSession().scope === "admin"
          ? html`<voltgate-button size="sm" icon="edit" @click=${() => (this.editing = true)}
              >${t(`${NS}.edit`)}</voltgate-button
            >`
          : nothing
      }
    </div>`;
  }

  /** Warum gerade nichts ankommt: kein Addon stellt zu bzw. kein Kanal nimmt Meldungen an */
  private renderDelivery({ delivery }: AssetNotifications) {
    if (delivery === "ready") return nothing;
    return html`<p class="note" data-testid="delivery">
      <voltgate-icon name="info" size="16"></voltgate-icon>
      <span>${t(`${NS}.delivery.${delivery}`)}</span>
    </p>`;
  }

  private renderEdit(run: RunDetection) {
    return html`<voltgate-dialog
      open
      width="480"
      heading=${t(`${NS}.editTitle`, { name: this.asset.name })}
      @voltgate-close=${() => (this.editing = false)}
    >
      <voltgate-form
        .schema=${runSchema(run.source)}
        .values=${{ threshold: run.threshold, delay: run.delay }}
        .t=${t}
      ></voltgate-form>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderSave(run)}
    </voltgate-dialog>`;
  }

  private renderSave(run: RunDetection) {
    return html`<voltgate-button
      slot="actions"
      variant="primary"
      ?disabled=${this.busy}
      @click=${() => void this.saveRun(run)}
      >${t("shell.save")}</voltgate-button
    >`;
  }

  private path(): string {
    return `/api/v1/assets/${encodeURIComponent(this.asset.id)}/notifications`;
  }

  /** Der letzte Klick zählt */
  private setMode({ kind, mode }: NotificationRule): Promise<void> {
    return guarded(this, async () => {
      const init = { method: "PUT", body: { mode } } as const;
      this.info = await api<AssetNotifications>(`${this.path()}/rules/${kind}`, init);
    });
  }

  /** Bei der Wallbox fehlt die Schwelle im Formular, sie bleibt wie sie ist */
  private async saveRun(run: RunDetection): Promise<void> {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form?.validate()) return;
    const { threshold = run.threshold, delay } = form.value as Partial<RunSettings>;
    await guardedOnce(this, async () => {
      const init = { method: "PUT", body: { threshold, delay } } as const;
      this.info = await api<AssetNotifications>(`${this.path()}/run`, init);
      this.editing = false;
    });
  }

  private load(): Promise<void> {
    return guarded(this, async () => {
      this.info = await api<AssetNotifications>(this.path());
    });
  }
}

customElements.define("voltgate-device-notifications-card", DeviceNotificationsCard);
