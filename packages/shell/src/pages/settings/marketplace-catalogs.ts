// Kataloge mit Signaturstatus: neu laden, fremde Kataloge mit URL und Public Key hinzufügen
// (nach Bestätigung „von Dritten“) und entfernen; meldet Änderungen mit `changed`
import type { CatalogInfo, CatalogList } from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

const STATE_VARIANT: Record<CatalogInfo["state"], BadgeVariant> = {
  ok: "success",
  error: "danger",
  unknown: "neutral",
};

export class MarketplaceCatalogs extends LitElement {
  static override properties = {
    catalogs: { state: true },
    accepted: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      ul {
        list-style: none;
        padding: 0;
        margin: 0 0 var(--voltgate-space-4);
        display: grid;
        gap: var(--voltgate-space-3);
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
        overflow-wrap: anywhere;
      }
      textarea {
        font: inherit;
        font-family: var(--voltgate-font-mono, monospace);
        min-height: 4rem;
        padding: var(--voltgate-space-2);
        border-radius: var(--voltgate-radius-md);
        border: 1px solid var(--voltgate-color-border);
        background: var(--voltgate-color-bg);
        color: var(--voltgate-color-text);
      }
    `,
  ];
  declare catalogs: CatalogInfo[];
  declare accepted: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.catalogs = [];
    this.accepted = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.run(() => this.request("POST", "/api/v1/catalogs/refresh"));
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.marketplace.catalogs")}>
      <ul data-testid="catalogs">
        ${this.catalogs.map((catalog) => this.renderCatalog(catalog))}
      </ul>
      <voltgate-button
        @click=${() => void this.run(() => this.request("POST", "/api/v1/catalogs/refresh"))}
        >${t("shell.marketplace.refresh")}</voltgate-button
      >
      ${this.renderAddForm()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderCatalog(catalog: CatalogInfo) {
    return html`<li data-catalog=${catalog.id}>
      <div class="head">
        <strong>${catalog.url}</strong>
        <voltgate-badge variant=${catalog.tier === "official" ? "info" : "warning"}
          >${t(`core.addon.tier.${catalog.tier}`)}</voltgate-badge
        >
        <voltgate-badge variant=${STATE_VARIANT[catalog.state]} data-testid="catalog-state"
          >${t(`shell.marketplace.state.${catalog.state}`, { entries: catalog.entries })}</voltgate-badge
        >
        ${catalog.tier === "official" ? nothing : this.renderRemove(catalog)}
      </div>
      <p class="hint">${t("shell.marketplace.keyId", { keyId: catalog.keyId ?? "–" })}</p>
      ${
        catalog.error
          ? html`<p class="error" data-testid="catalog-error">${catalog.error}</p>`
          : nothing
      }
    </li>`;
  }

  private renderRemove(catalog: CatalogInfo) {
    const remove = () =>
      void this.run(async () => {
        await api(`/api/v1/catalogs/${catalog.id}`, { method: "DELETE" });
        await this.request("GET", "/api/v1/catalogs");
      });
    return html`<voltgate-button variant="danger" @click=${remove}
      >${t("shell.marketplace.removeCatalog")}</voltgate-button
    >`;
  }

  private renderAddForm() {
    return html`<form @submit=${this.add}>
      <h3>${t("shell.marketplace.addCatalog")}</h3>
      <p class="warning" role="note">${t("shell.marketplace.catalogWarning")}</p>
      <label>${t("shell.marketplace.catalogUrl")} <input name="url" type="url" required /></label>
      <label
        >${t("shell.marketplace.publicKey")} <textarea name="publicKey" required></textarea>
      </label>
      <label class="inline">
        <input type="checkbox" name="accept" @change=${this.onAccept} />
        ${t("shell.marketplace.acceptCatalog")}
      </label>
      <voltgate-button type="submit" variant="primary" ?disabled=${!this.accepted}
        >${t("shell.marketplace.add")}</voltgate-button
      >
    </form>`;
  }

  private onAccept(event: Event): void {
    this.accepted = (event.target as HTMLInputElement).checked;
  }

  private add(event: SubmitEvent): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const body = { url: data.get("url"), publicKey: data.get("publicKey"), confirm: true };
    void this.run(async () => {
      await api<CatalogInfo>("/api/v1/catalogs", { method: "POST", body });
      form.reset();
      this.accepted = false;
      await this.request("GET", "/api/v1/catalogs");
    });
  }

  private async request(method: "GET" | "POST", path: string): Promise<void> {
    this.catalogs = (await api<CatalogList>(path, { method })).catalogs;
    this.dispatchEvent(new CustomEvent("changed", { bubbles: true }));
  }

  /** Fehlergrenze der Aktionen: Meldung auf der Karte */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-marketplace-catalogs", MarketplaceCatalogs);
