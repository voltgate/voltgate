// Reiter „Marketplace“: Suche, Kategorie-Chips und Kanal; Karten im Raster und darunter der Stand der
// Kataloge. Vor jeder Installation zeigt ein Dialog den Plan mit Abhängigkeiten und Berechtigungen.
import type {
  AddonCategory,
  CatalogChannel,
  CatalogInfo,
  CatalogList,
  MarketplaceEntry,
  MarketplaceList,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import { reloadEvent } from "./addon-actions.js";
import { CATEGORY_ORDER } from "./addon-model.js";
import { cardStyles } from "../../card-styles.js";
import { channelOptions, entryText } from "./marketplace-entry.js";
import { installFromCatalog } from "./marketplace-install.js";
import { loadRecommendation, renderRecommendation } from "./marketplace-recommend.js";

interface Query {
  q: string;
  category: AddonCategory | "";
  channel: CatalogChannel;
}

export class AddonsMarketplace extends LitElement {
  static override properties = {
    entries: { state: true },
    recommended: { state: true },
    catalogs: { state: true },
    query: { state: true },
    busy: { state: true },
    message: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
      }
      voltgate-search {
        flex: 1 1 16rem;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 12px;
      }
      .sources {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .sources voltgate-icon {
        color: var(--voltgate-color-success);
      }
      .sources .error voltgate-icon {
        color: var(--voltgate-color-danger);
      }
      @media (max-width: 899px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];
  declare entries: MarketplaceEntry[];
  declare recommended: MarketplaceEntry | null;
  declare catalogs: CatalogInfo[];
  declare query: Query;
  declare busy: boolean;
  declare message: string;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.entries = [];
    this.recommended = null;
    this.catalogs = [];
    this.query = { q: "", category: "", channel: "stable" };
    this.busy = false;
    this.message = "";
    this.error = "";
  }

  /** Kataloge neu laden (Updates und neue Einträge), dann die Einträge */
  override connectedCallback(): void {
    super.connectedCallback();
    void this.run(async () => {
      const path = "/api/v1/catalogs/refresh";
      this.catalogs = (await api<CatalogList>(path, { method: "POST" })).catalogs;
      await this.load();
      this.recommended = await loadRecommendation();
    });
  }

  override render() {
    return html`<div class="stack">
      ${this.renderFilters()} ${this.renderResult()} ${this.renderRecommendation()}
      ${this.renderEntries()} ${this.renderSources()}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </div>`;
  }

  private renderFilters() {
    return html`<div class="filters">
      <voltgate-search
        placeholder=${t("shell.marketplace.searchPlaceholder")}
        label=${t("shell.marketplace.search")}
        .value=${this.query.q}
        @input=${(e: Event) => this.filter({ q: (e.currentTarget as HTMLInputElement).value })}
      ></voltgate-search>
      ${this.renderCategories()}
      <voltgate-mode-switch
        size="sm"
        label=${t("shell.marketplace.channel")}
        .options=${channelOptions()}
        .value=${this.query.channel}
        @voltgate-change=${(e: CustomEvent<{ value: CatalogChannel }>) =>
          this.filter({ channel: e.detail.value })}
      ></voltgate-mode-switch>
    </div>`;
  }

  private renderCategories() {
    const options = [
      { value: "" as const, label: t("shell.marketplace.allCategories") },
      ...CATEGORY_ORDER.map((value) => ({ value, label: t(`shell.addons.category.${value}`) })),
    ];
    return html`<div class="chips" role="group" aria-label=${t("shell.marketplace.category")}>
      ${options.map(
        (option) =>
          html`<voltgate-chip
            data-category=${option.value}
            ?selected=${option.value === this.query.category}
            @click=${() => this.filter({ category: option.value })}
            >${option.label}</voltgate-chip
          >`,
      )}
    </div>`;
  }

  /** Nur im Kanal „Stabil“, unabhängig von Suche und Chips */
  private renderRecommendation() {
    if (!this.recommended || this.query.channel !== "stable") return nothing;
    return renderRecommendation(this.recommended, this.busy, (entry) => void this.install(entry));
  }

  private renderEntries() {
    if (this.entries.length === 0) return html`<p class="hint">${t("shell.marketplace.empty")}</p>`;
    return html`<div class="grid">
      ${this.entries.map(
        (entry) =>
          html`<voltgate-marketplace-entry
            data-entry=${entry.id}
            .entry=${entry}
            ?busy=${this.busy}
            @install=${() => void this.install(entry)}
          ></voltgate-marketplace-entry>`,
      )}
    </div>`;
  }

  /** Stand der Kataloge: „Katalog voltgate · Signatur gültig · 42 Einträge“ */
  private renderSources() {
    return html`<div class="sources muted" data-testid="sources">
      ${this.catalogs.map((catalog) => {
        const tier =
          catalog.tier === "official" ? "" : ` (${t(`core.addon.tier.${catalog.tier}`)})`;
        const state = t(`shell.marketplace.state.${catalog.state}`, { entries: catalog.entries });
        return html`<span class="row ${catalog.state === "error" ? "error" : ""}">
          <voltgate-icon name="shield" size="14"></voltgate-icon>
          ${t("shell.marketplace.catalogLine", { name: catalog.id })}${tier} · ${state}
        </span>`;
      })}
    </div>`;
  }

  private renderResult() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    return this.message ? html`<p class="success" role="status">${this.message}</p>` : nothing;
  }

  private filter(change: Partial<Query>): void {
    this.query = { ...this.query, ...change };
    void this.run(async () => this.load());
  }

  private async load(): Promise<void> {
    const params = new URLSearchParams({ channel: this.query.channel });
    if (this.query.q) params.set("q", this.query.q);
    if (this.query.category) params.set("category", this.query.category);
    this.entries = (await api<MarketplaceList>(`/api/v1/marketplace?${params}`)).entries;
  }

  /** Plan holen, bestätigen lassen, dann installieren */
  private async install(entry: MarketplaceEntry): Promise<void> {
    this.busy = true;
    await this.run(async () => {
      const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
      if (!dialog) throw new Error("confirm dialog not rendered");
      const name = entryText(entry, "name");
      const request = { id: entry.id, channel: entry.channel, name, license: entry.license };
      if (!(await installFromCatalog(dialog, { ...request, update: entry.status === "update" })))
        return;
      await this.load();
      this.recommended = await loadRecommendation();
      this.message = t("shell.marketplace.done", { name });
      this.dispatchEvent(reloadEvent());
    });
    this.busy = false;
  }

  /** Fehlergrenze der Aktionen: Meldung über den Karten */
  private async run(action: () => Promise<void>): Promise<void> {
    try {
      this.error = "";
      this.message = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-addons-marketplace", AddonsMarketplace);
