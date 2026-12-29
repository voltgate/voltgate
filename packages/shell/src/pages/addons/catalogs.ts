// Reiter „Kataloge“: Liste mit Herkunft und Signaturstatus, neu laden, fremde Kataloge mit URL und
// Public Key hinzufügen (nach Bestätigung „von Dritten“) und entfernen. „Kataloge neu laden“ dreht das
// Icon und meldet das Ergebnis als Popup (Warnung, wenn ein Katalog nicht erreichbar war).
import type { CatalogInfo, CatalogList, ErrorResponse } from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText, guarded, guardedOnce, statusErrorOf, type GuardOptions } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { cardStyles } from "../../card-styles.js";
import { technicalDetails, technicalDetailsStyles } from "../../technical-details.js";
import { showToast } from "../../toast.js";

const CATALOGS = "/api/v1/catalogs";
const REFRESH = `${CATALOGS}/refresh`;

const STATE_VARIANT: Record<CatalogInfo["state"], BadgeVariant> = {
  ok: "success",
  error: "danger",
  unknown: "neutral",
};

export class AddonsCatalogs extends LitElement {
  static override properties = {
    catalogs: { state: true },
    accepted: { state: true },
    refreshing: { state: true },
    busy: { state: true },
    error: { state: true },
    failure: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    technicalDetailsStyles,
    css`
      .li .t {
        overflow-wrap: anywhere;
      }
      textarea {
        font: inherit;
        font-family: var(--voltgate-font-family-mono);
        min-height: 4rem;
        padding: var(--voltgate-space-2);
        border-radius: var(--voltgate-radius-control);
        border: 1px solid var(--voltgate-color-border);
        background: var(--voltgate-color-surface);
        color: var(--voltgate-color-text);
      }
    `,
  ];
  declare catalogs: CatalogInfo[];
  declare accepted: boolean;
  declare refreshing: boolean;
  /** Ein Katalog wird hinzugefügt oder entfernt */
  declare busy: boolean;
  declare error: string;
  /** Antwort zu `error`, für „Technische Details“ */
  declare failure: ErrorResponse | null;

  constructor() {
    super();
    new StoreController(this);
    this.catalogs = [];
    this.accepted = false;
    this.refreshing = false;
    this.busy = false;
    this.error = "";
    this.failure = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(
      this,
      async () => {
        this.failure = null;
        await this.request("POST", REFRESH);
      },
      this.withDetails,
    );
  }

  override render() {
    return html`<div class="stack">
      <voltgate-card heading=${t("shell.marketplace.catalogs")}>
        ${this.renderRefresh()}
        <div class="list" data-testid="catalogs">
          ${this.catalogs.map((catalog) => this.renderCatalog(catalog))}
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${technicalDetails(this.failure)}
      </voltgate-card>
      <voltgate-card heading=${t("shell.marketplace.addCatalog")}
        >${this.renderAddForm()}</voltgate-card
      >
    </div>`;
  }

  private renderRefresh() {
    return html`<voltgate-button
      slot="actions"
      size="sm"
      icon="refresh"
      ?busy=${this.refreshing}
      @click=${this.refresh}
      >${t("shell.marketplace.refresh")}</voltgate-button
    >`;
  }

  private renderCatalog(catalog: CatalogInfo) {
    return html`<div class="li" data-catalog=${catalog.id}>
      <span class="di"><voltgate-icon name="shield" size="16"></voltgate-icon></span>
      <div class="t">
        ${this.renderBadges(catalog)}
        <small
          >${catalog.url} · ${t("shell.marketplace.keyId", { keyId: catalog.keyId ?? "–" })}</small
        >
        ${catalog.error ? this.renderCatalogError(catalog.error) : nothing}
      </div>
      ${catalog.tier === "official" ? nothing : this.renderRemove(catalog)}
    </div>`;
  }

  private renderCatalogError(error: ErrorResponse) {
    return html`<small class="error" data-testid="catalog-error">${errorText(error)}</small>
      ${technicalDetails(error)}`;
  }

  private renderBadges(catalog: CatalogInfo) {
    return html`<span class="row">
      <span class="name">${catalog.id}</span>
      <voltgate-badge variant=${catalog.tier === "official" ? "info" : "danger"}
        >${t(`core.addon.tier.${catalog.tier}`)}</voltgate-badge
      >
      <voltgate-badge variant=${STATE_VARIANT[catalog.state]} data-testid="catalog-state"
        >${t(`shell.marketplace.state.${catalog.state}`, { entries: catalog.entries })}</voltgate-badge
      >
    </span>`;
  }

  private renderRemove(catalog: CatalogInfo) {
    return html`<voltgate-button
      variant="danger"
      size="sm"
      ?disabled=${this.busy}
      @click=${() => this.change(() => api(`${CATALOGS}/${catalog.id}`, { method: "DELETE" }))}
      >${t("shell.marketplace.removeCatalog")}</voltgate-button
    >`;
  }

  private renderAddForm() {
    return html`<form @submit=${this.add}>
      <p class="warning" role="note">${t("shell.marketplace.catalogWarning")}</p>
      <label>${t("shell.marketplace.catalogUrl")} <input name="url" type="url" required /></label>
      <label
        >${t("shell.marketplace.publicKey")} <textarea name="publicKey" required></textarea>
      </label>
      <label class="inline">
        <input type="checkbox" name="accept" required @change=${this.onAccept} />
        ${t("shell.marketplace.acceptCatalog")}
      </label>
      <voltgate-button type="submit" variant="primary" ?disabled=${!this.accepted || this.busy}
        >${t("shell.marketplace.add")}</voltgate-button
      >
    </form>`;
  }

  private onAccept(event: Event): void {
    this.accepted = (event.target as HTMLInputElement).checked;
  }

  /** Nur mit Haken: Enter in einem Feld sendet auch bei gesperrtem Knopf ab */
  private add(event: SubmitEvent): void {
    event.preventDefault();
    if (!this.accepted) return;
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const body = { url: data.get("url"), publicKey: data.get("publicKey"), confirm: true };
    this.change(async () => {
      await api<CatalogInfo>(CATALOGS, { method: "POST", body });
      form.reset();
      this.accepted = false;
    });
  }

  /** Katalog hinzufügen bzw. entfernen, danach die Liste neu */
  private change(action: () => Promise<unknown>): void {
    void guardedOnce(
      this,
      async () => {
        this.failure = null;
        await action();
        await this.request("GET", CATALOGS);
      },
      this.withDetails,
    );
  }

  /** Ausdrücklich neu geladen: Rückmeldung als Popup, Fehler auf der Karte */
  private readonly refresh = async () => {
    if (this.refreshing) return;
    this.refreshing = true;
    await guarded(this, () => this.refreshAll(), this.withDetails);
    this.refreshing = false;
  };

  private async refreshAll(): Promise<void> {
    this.failure = null;
    await this.request("POST", REFRESH);
    const failed = this.catalogs.some((catalog) => catalog.state === "error");
    if (failed) showToast(t("shell.marketplace.refreshedPartly"), "warning");
    else showToast(t("shell.marketplace.refreshed"));
  }

  private async request(method: "GET" | "POST", path: string): Promise<void> {
    this.catalogs = (await api<CatalogList>(path, { method })).catalogs;
  }

  /** Fehler auf der Karte mit „Technische Details“ */
  private readonly withDetails: GuardOptions = {
    onError: (err) => (this.failure = statusErrorOf(err)),
  };
}

customElements.define("voltgate-addons-catalogs", AddonsCatalogs);
