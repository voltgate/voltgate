// Karte „Strategien“ im Gerätedetail: je passende Strategie eine Zeile (`strategy-row.ts`) in der
// Reihenfolge des Hauses als Akkordeon (eine Zeile offen, anfangs die erste eingeschaltete), ein
// gemeinsamer Entwurf (`StrategyDraft`) mit „Verwerfen“/„Übernehmen“ (der Reihe nach
// `PUT …/targets/:node`), Hinweis ohne „Schalten erlauben“ und Views fremder Addons unter „Weitere
// Einstellungen“. Ohne `canSetTarget` nur lesend. Die Vorschau rechnet die Seite:
// Änderungen gehen als `voltgate-preview-request` hinaus, der Ausblick kommt als `outlook` zurück.
import type {
  Asset,
  AssetOutlook,
  StrategyInfo,
  StrategyTarget,
  ViewSlot,
} from "@voltgate/sdk/schema";
import type { FormErrors, NodeOption } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { viewStore } from "../../addon-loader.js";
import { api, ApiError } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { errorText, guarded } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../slot-host.js";
import { lockBanner, type LockHint } from "./lock-banner.js";
import { StrategyDraft, targetKey } from "./strategy-draft.js";
import "./strategy-row.js";
import type { DraftChange } from "./strategy-row.js";

const NS = "shell.devices.strategies";

/** Inhalt von `voltgate-preview-request` */
export interface PreviewRequest {
  body: ReturnType<StrategyDraft["previewBody"]>;
  /** Nach dem Speichern: gespeicherten Stand neu holen */
  savedChanged: boolean;
}

/** Slot für Views fremder Addons (`consumer.actions` bzw. `storage.actions`) */
export interface ExtraSlot {
  name: ViewSlot;
  props: Record<string, unknown>;
}

export class StrategiesCard extends LitElement {
  static override properties = {
    asset: { attribute: false },
    strategies: { attribute: false },
    nodes: { attribute: false },
    outlook: { attribute: false },
    readonly: { type: Boolean },
    admin: { type: Boolean },
    lock: { attribute: false },
    extra: { attribute: false },
    targets: { state: true },
    open: { state: true },
    draft: { state: true },
    errors: { state: true },
    failures: { state: true },
    invalid: { state: true },
    saving: { state: true },
    saved: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
        margin-top: var(--voltgate-space-2);
        padding-top: var(--voltgate-space-2);
        border-top: 1px solid var(--voltgate-color-divider);
      }
      .foot .muted {
        flex: 1;
      }
      .foot .unsaved {
        color: var(--voltgate-color-warning);
      }
      .order {
        font-size: var(--voltgate-font-size-hint);
      }
    `,
  ];
  declare asset: Asset;
  /** Passende Strategien in der Reihenfolge des Hauses (`strategiesFor`) */
  declare strategies: StrategyInfo[];
  declare nodes: NodeOption[];
  /** Ausblick mit Entwurf von der Seite */
  declare outlook: AssetOutlook | null;
  declare readonly: boolean;
  declare admin: boolean;
  declare lock: LockHint;
  declare extra: ExtraSlot | null;
  declare targets: Map<string, StrategyTarget>;
  /** Aufgeklappte Zeile */
  declare open: string | null;
  declare draft: StrategyDraft;
  /** Fehler je Feld und Strategie (Prüfung im Browser bzw. 422 `settings-invalid`) */
  declare errors: Record<string, FormErrors>;
  /** Fehler beim Speichern je Strategie */
  declare failures: Record<string, string>;
  declare invalid: ReadonlySet<string>;
  declare saving: boolean;
  declare saved: boolean;
  declare error: string;
  /** Gerät und Strategien, zu denen `targets` geladen sind */
  private loadedFor = "";

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { strategies: [], nodes: [], outlook: null, readonly: false });
    Object.assign(this, { admin: false, lock: null, extra: null, targets: new Map(), open: null });
    Object.assign(this, { draft: StrategyDraft.from([]), errors: {}, failures: {} });
    Object.assign(this, { invalid: new Set(), saving: false, saved: false, error: "" });
  }

  protected override willUpdate(): void {
    const key = [this.asset.id, ...this.strategies.map((each) => each.key)].join("|");
    if (key === this.loadedFor) return;
    this.loadedFor = key;
    void this.load();
  }

  override render() {
    return html`<voltgate-card heading=${t(`${NS}.title`)} data-testid="strategies">
      ${this.renderOrder()} ${lockBanner(this.lock, "strategy-locked", this)}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <div @voltgate-draft-change=${this.onDraft} @voltgate-row-open=${this.onOpen}>
        ${this.strategies.map((s, index) => this.renderRow(s, index))}
      </div>
      ${this.readonly ? nothing : this.renderFoot()} ${this.renderExtra()}
    </voltgate-card>`;
  }

  /** Farbe wie in der Vorschau: Position unter den Strategien des Geräts */
  private renderRow(strategy: StrategyInfo, index: number) {
    const target = this.targets.get(strategy.key);
    const body = this.draft.get(strategy.key);
    if (!target || !body) return nothing;
    return html`<voltgate-device-strategy-row
      data-strategy=${strategy.key}
      .strategy=${strategy}
      .body=${body}
      ?expanded=${this.open === strategy.key}
      color="var(--voltgate-color-strategy-${(index % 4) + 1})"
      .schema=${target.schema}
      .outlook=${this.outlook}
      .errors=${this.errors[strategy.key] ?? {}}
      .error=${this.failures[strategy.key] ?? ""}
      .nodes=${this.nodes}
      ?readonly=${this.readonly}
    ></voltgate-device-strategy-row>`;
  }

  private renderOrder() {
    const link = this.admin
      ? html` · <a href="#/addons/strategies">${t(`${NS}.changeOrder`)}</a>`
      : nothing;
    return html`<span slot="actions" class="order muted">${t(`${NS}.order`)}${link}</span>`;
  }

  private renderFoot() {
    const changed = this.draft.changed();
    const blocked = changed.length === 0 || this.invalid.size > 0 || this.saving;
    const unsaved = changed.length > 0 ? "unsaved" : "";
    return html`<div class="foot" data-testid="strategy-footer">
      <span class="muted ${unsaved}" role="status">${this.footText(changed)}</span>
      <voltgate-button ?disabled=${changed.length === 0 || this.saving} @click=${this.discard}
        >${t(`${NS}.discard`)}</voltgate-button
      >
      <voltgate-button variant="primary" ?disabled=${blocked} @click=${this.apply}
        >${t(`${NS}.apply`)}</voltgate-button
      >
    </div>`;
  }

  private footText(changed: readonly string[]): string {
    if (changed.length > 0) return t(`${NS}.unsaved`, { names: this.namesOf(changed) });
    return t(this.saved ? `${NS}.saved` : `${NS}.allSaved`);
  }

  /** Views fremder Addons im Slot der Funktion; ohne Views nichts */
  private renderExtra() {
    if (!this.extra || viewStore.forSlot(this.extra.name).length === 0) return nothing;
    return html`<details>
      <summary>${t(`${NS}.moreSettings`)}</summary>
      <voltgate-slot name=${this.extra.name} .props=${this.extra.props}></voltgate-slot>
    </details>`;
  }

  private namesOf(keys: readonly string[]): string {
    const names = keys.map((key) => this.strategies.find((each) => each.key === key)?.name ?? key);
    return names.map((name) => t(name)).join(", ");
  }

  private readonly onOpen = (event: CustomEvent<{ key: string; open: boolean }>) => {
    this.open = event.detail.open ? event.detail.key : null;
  };

  private readonly onDraft = (event: CustomEvent<DraftChange>) => {
    const { key, patch, valid, errors } = event.detail;
    this.draft = this.draft.set(key, patch);
    this.errors = { ...this.errors, [key]: errors };
    this.invalid = withMember(this.invalid, key, !valid);
    this.saved = false;
    if (this.invalid.size === 0) this.requestPreview(false);
  };

  private readonly discard = () => {
    Object.assign(this, { draft: this.draft.discard(), errors: {}, failures: {} });
    this.invalid = new Set();
    this.requestPreview(false);
  };

  /** Speichert jede geänderte Strategie der Reihe nach; beim ersten Fehler bleibt der Rest */
  private readonly apply = async () => {
    this.saving = true;
    const ok = await this.saveAll();
    Object.assign(this, { saving: false, saved: ok });
    this.requestPreview(true);
    // Pille des Speichers und aktive Ziele der Seite neu laden; der Entwurf bleibt
    this.dispatchEvent(new Event("voltgate-devices-changed", { bubbles: true, composed: true }));
  };

  private async saveAll(): Promise<boolean> {
    for (const key of this.draft.changed()) {
      if (!(await this.saveOne(key))) return false;
    }
    return true;
  }

  private async saveOne(key: string): Promise<boolean> {
    const body = this.draft.get(key);
    if (!body) return true;
    try {
      const target = await api<StrategyTarget>(this.path(key), { method: "PUT", body });
      this.draft = this.draft.markSaved(key, target);
      this.targets = new Map([...this.targets, [key, target]]);
      this.failures = { ...this.failures, [key]: "" };
      return true;
    } catch (err) {
      this.failed(key, err);
      return false;
    }
  }

  /** Fehler an der Zeile; `settings-invalid` markiert die Felder */
  private failed(key: string, err: unknown): void {
    if (err instanceof ApiError && err.code === "settings-invalid") {
      const fields = (err.details.fields ?? {}) as FormErrors;
      this.errors = { ...this.errors, [key]: fields };
    }
    this.failures = { ...this.failures, [key]: errorText(err) };
  }

  private requestPreview(savedChanged: boolean): void {
    const detail: PreviewRequest = { body: this.draft.previewBody(), savedChanged };
    this.dispatchEvent(
      new CustomEvent("voltgate-preview-request", { detail, bubbles: true, composed: true }),
    );
  }

  private path(key: string): string {
    const [addon = "", id = ""] = key.split("/");
    const parts = [addon, id, "targets", this.asset.id].map(encodeURIComponent);
    return `/api/v1/strategies/${parts.join("/")}`;
  }

  /** Ziele aller Strategien; ein neuer Satz ersetzt den Entwurf */
  private load(): Promise<void> {
    return guarded(this, async () => {
      const list = await Promise.all(
        this.strategies.map((each) => api<StrategyTarget>(this.path(each.key))),
      );
      this.targets = new Map(list.map((target) => [targetKey(target), target]));
      const first = list.find((target) => target.enabled);
      this.open = first ? targetKey(first) : null;
      Object.assign(this, { draft: StrategyDraft.from(list), errors: {}, failures: {} });
      Object.assign(this, { invalid: new Set(), saved: false });
    });
  }
}

function withMember(set: ReadonlySet<string>, key: string, member: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (member) next.add(key);
  else next.delete(key);
  return next;
}

customElements.define("voltgate-device-strategies", StrategiesCard);
