// Marketplace: Kataloge, Suche mit Filtern (Kategorie, Kanal) und Installation nach Plan.
// Vor jeder Installation zeigt ein Dialog den Plan mit Abhängigkeiten, Stufen und Berechtigungen.
import type {
  AddonCategory,
  CatalogChannel,
  InstallPlan,
  MarketplaceEntry,
  MarketplaceList,
  PlanStep,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import { permissionTexts } from "./addons.js";
import "./marketplace-catalogs.js";
import { channelOptions, entryText, isThirdParty } from "./marketplace-entry.js";

const CATEGORIES: AddonCategory[] = ["device", "function", "view", "locale"];

export class MarketplacePage extends LitElement {
  static override properties = {
    entries: { state: true },
    busy: { state: true },
    message: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .filters {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
        gap: var(--voltgate-space-3);
        margin-bottom: var(--voltgate-space-4);
      }
      ul.entries {
        list-style: none;
        padding: 0;
        margin: 0;
        display: grid;
        gap: var(--voltgate-space-4);
      }
      ul.entries > li + li {
        border-top: 1px solid var(--voltgate-color-border);
        padding-top: var(--voltgate-space-4);
      }
    `,
  ];
  declare entries: MarketplaceEntry[];
  declare busy: boolean;
  declare message: string;
  declare error: string;
  private query = { q: "", category: "", channel: "stable" as CatalogChannel };

  constructor() {
    super();
    new StoreController(this);
    this.entries = [];
    this.busy = false;
    this.message = "";
    this.error = "";
  }

  override render() {
    return html`<div class="stack">
      <voltgate-marketplace-catalogs
        @changed=${() => void this.load()}
      ></voltgate-marketplace-catalogs>
      <voltgate-card heading=${t("shell.marketplace.title")}>
        ${this.renderFilters()} ${this.renderEntries()} ${this.renderResult()}
      </voltgate-card>
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </div>`;
  }

  private renderFilters() {
    return html`<div class="filters">
      <label
        >${t("shell.marketplace.search")}
        <input name="q" type="search" @input=${this.onFilter} />
      </label>
      <label
        >${t("shell.marketplace.category")}
        <select name="category" @change=${this.onFilter}>
          ${categoryOptions()}
        </select>
      </label>
      <label
        >${t("shell.marketplace.channel")}
        <select name="channel" @change=${this.onFilter}>
          ${channelOptions(this.query.channel)}
        </select>
      </label>
    </div>`;
  }

  private renderEntries() {
    if (this.entries.length === 0) return html`<p class="hint">${t("shell.marketplace.empty")}</p>`;
    return html`<ul class="entries">
      ${this.entries.map(
        (entry) =>
          html`<li data-entry=${entry.id}>
            <voltgate-marketplace-entry
              .entry=${entry}
              ?busy=${this.busy}
              @install=${() => void this.install(entry)}
            ></voltgate-marketplace-entry>
          </li>`,
      )}
    </ul>`;
  }

  private renderResult() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    return this.message ? html`<p class="success" role="status">${this.message}</p>` : nothing;
  }

  private onFilter(event: Event): void {
    const field = event.target as HTMLInputElement | HTMLSelectElement;
    this.query = { ...this.query, [field.name]: field.value };
    void this.load();
  }

  private async load(): Promise<void> {
    const params = new URLSearchParams({ channel: this.query.channel });
    if (this.query.q) params.set("q", this.query.q);
    if (this.query.category) params.set("category", this.query.category);
    await this.run(async () => {
      this.entries = (await api<MarketplaceList>(`/api/v1/marketplace?${params}`)).entries;
    });
  }

  /** Plan holen, bestätigen lassen, dann installieren */
  private async install(entry: MarketplaceEntry): Promise<void> {
    this.busy = true;
    await this.run(async () => {
      const body = { id: entry.id, channel: entry.channel };
      const plan = await api<InstallPlan>("/api/v1/marketplace/plan", { method: "POST", body });
      if (!(await this.confirmPlan(entry, plan.steps))) return;
      await api("/api/v1/marketplace/install", {
        method: "POST",
        body: { ...body, confirm: true },
      });
      await store.reloadTexts();
      await this.load();
      // Nach dem Neuladen, weil `load` die Meldungen zurücksetzt
      this.message = t("shell.marketplace.done", { name: entryText(entry, "name") });
    });
    this.busy = false;
  }

  private confirmPlan(entry: MarketplaceEntry, steps: PlanStep[]): Promise<boolean> {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog.ask({
      heading: t("shell.marketplace.planTitle", { name: entryText(entry, "name") }),
      body: planBody(steps),
      confirm: t(`shell.marketplace.${entry.status === "update" ? "update" : "install"}`),
    });
  }

  /** Fehlergrenze der Aktionen: Meldung unter der Liste */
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

function categoryOptions() {
  return html`<option value="">${t("shell.marketplace.allCategories")}</option>
    ${CATEGORIES.map(
      (c) => html`<option value=${c}>${t(`shell.marketplace.categories.${c}`)}</option>`,
    )}`;
}

/** Schritte des Plans: Aktion, Version, Stufe, Herkunft, Berechtigungen */
function planBody(steps: PlanStep[]) {
  const thirdParty = steps.some((step) => isThirdParty(step.tier));
  return html`${
      thirdParty
        ? html`<p class="warning" role="note">${t("shell.marketplace.thirdParty")}</p>`
        : nothing
    }
    <ol data-testid="plan">
      ${steps.map((step) => html`<li>${stepText(step)}${stepPermissions(step)}</li>`)}
    </ol>`;
}

function stepText(step: PlanStep): string {
  const params = {
    ...{ id: step.id, version: step.version, previous: step.previousVersion ?? "" },
    ...{ tier: t(`core.addon.tier.${step.tier}`), requiredBy: step.requiredBy ?? "" },
  };
  const text = t(`shell.marketplace.step.${step.action}`, params);
  return step.requiredBy ? `${text} ${t("shell.marketplace.step.requiredBy", params)}` : text;
}

function stepPermissions(step: PlanStep) {
  const texts = permissionTexts(step);
  if (texts.length === 0) return nothing;
  return html`<ul>
    ${texts.map((text) => html`<li>${text}</li>`)}
  </ul>`;
}

customElements.define("voltgate-settings-marketplace", MarketplacePage);
