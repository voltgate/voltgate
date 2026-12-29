// Karte eines Marketplace-Eintrags: Name, Kategorie und Version, Herkunft, Hinweis „von Dritten“,
// Abhängigkeiten, Status mit Grund; „Installieren“ bzw. „Aktualisieren“ meldet `install`.
// Dazu Texte aus dem Katalog in der Sprache der Shell (auch für „Gerät hinzufügen“).
import type {
  AddonTier,
  CatalogTexts,
  DiscoverySuggestion,
  MarketplaceDeviceType,
  MarketplaceEntry,
} from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { categoryIcon, categoryOf, originOf } from "./addon-model.js";
import { cardStyles } from "../../card-styles.js";

export const TIER_VARIANT: Record<AddonTier, BadgeVariant> = {
  official: "info",
  community: "warning",
  "third-party": "warning",
  local: "warning",
};

type LocaleTexts = CatalogTexts[string];

/** Text aus dem Katalog in der Sprache der Shell, sonst en oder de */
function catalogText(
  texts: CatalogTexts,
  pick: (texts: LocaleTexts) => string | undefined,
): string | undefined {
  for (const lang of [store.i18n.locale, "en", "de"]) {
    const localeTexts = texts[lang];
    const text = localeTexts ? pick(localeTexts) : undefined;
    if (text !== undefined) return text;
  }
  return undefined;
}

/** Name und Beschreibung in der Sprache der Shell, sonst en, de oder der Schlüssel */
export function entryText(entry: MarketplaceEntry, field: "name" | "description"): string {
  return catalogText(entry.texts, (texts) => texts[field]) ?? t(entry[field]);
}

/** Name bzw. Beschreibung eines Gerätetyps aus dem Katalog, sonst der Schlüssel */
export function offerText(offer: MarketplaceDeviceType, field: "name" | "description"): string {
  const text = catalogText(offer.texts, (texts) => texts.devices?.[offer.type]?.[field]);
  const key = offer[field];
  return text ?? (key ? t(key) : "");
}

/** Name des Addons, das einen Gerätetyp aus dem Katalog liefert */
export function offerAddonName(offer: MarketplaceDeviceType): string {
  return catalogText(offer.texts, (texts) => texts.name) ?? offer.addon;
}

/** Name des Addons eines Vorschlags aus „Gefunden im Netzwerk“: aus dem Katalog, sonst der Schlüssel (installiert) */
export function suggestionAddonName(suggestion: DiscoverySuggestion): string {
  return catalogText(suggestion.texts, (texts) => texts.name) ?? t(suggestion.name);
}

/** Kanäle für einen `voltgate-mode-switch` (Marketplace, Seite eines Addons) */
export function channelOptions(): { value: "stable" | "beta"; label: string }[] {
  return (["stable", "beta"] as const).map((value) => ({
    value,
    label: t(`shell.marketplace.channels.${value}`),
  }));
}

export function isThirdParty(tier: AddonTier): boolean {
  return tier === "community" || tier === "third-party";
}

/** Karte eines Eintrags nach `market_card`: Icon, Name, „Kategorie · Version“, Beschreibung, Herkunft */
export class MarketplaceEntryCard extends LitElement {
  static override properties = { entry: { attribute: false }, busy: { type: Boolean } };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--voltgate-space-1-5);
        padding: var(--voltgate-layout-gap) var(--voltgate-space-4);
        border: 1px solid var(--voltgate-color-border);
        border-radius: var(--voltgate-radius-md);
        background: var(--voltgate-color-surface);
      }
      p {
        margin: 0;
        font-size: var(--voltgate-font-size-label);
        line-height: 1.4;
      }
      p.description {
        min-height: 34px;
        color: var(--voltgate-color-muted);
      }
      .foot {
        display: flex;
        align-items: center;
        gap: var(--voltgate-space-2);
        margin-top: auto;
        padding-top: var(--voltgate-space-0-5);
      }
      .foot > :last-child {
        margin-left: auto;
      }
    `,
  ];
  declare entry: MarketplaceEntry;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    this.busy = false;
  }

  override render() {
    const entry = this.entry;
    return html`${this.renderHead(entry)}
      <p class="description">${entryText(entry, "description")}</p>
      ${isThirdParty(entry.tier) ? html`<p class="warning" data-testid="third-party">${t("shell.marketplace.thirdParty")}</p>` : nothing}
      ${this.renderDependencies(entry)}
      <div class="foot">${this.renderOrigin(entry)} ${this.renderAction(entry)}</div>`;
  }

  private renderHead(entry: MarketplaceEntry) {
    const category = t(`shell.addons.category.${categoryOf(entry.categories)}`);
    return html`<div class="dn">
      <span class="di"
        ><voltgate-icon name=${categoryIcon(entry.categories)} size="17"></voltgate-icon
      ></span>
      <div>
        <span class="row">
          <span class="name">${entryText(entry, "name")}</span>
          ${entry.isNew ? html`<voltgate-badge variant="success" data-testid="new">${t("shell.marketplace.new")}</voltgate-badge>` : nothing}
          ${entry.version.includes("-") ? html`<voltgate-badge variant="warning">${t("shell.marketplace.channels.beta")}</voltgate-badge>` : nothing}
        </span>
        <small>${category} · ${entry.version}</small>
      </div>
    </div>`;
  }

  private renderDependencies(entry: MarketplaceEntry) {
    const dependencies = Object.entries(entry.dependencies);
    if (dependencies.length === 0) return nothing;
    const list = dependencies.map(([id, range]) => `${id} ${range}`).join(", ");
    return html`<p class="muted" data-testid="dependencies">
      ${t("shell.marketplace.dependencies", { list })}
    </p>`;
  }

  private renderOrigin(entry: MarketplaceEntry) {
    const { origin, variant } = originOf({ source: "catalog", tier: entry.tier });
    return html`<voltgate-badge variant=${variant}
      >${t(`shell.addons.origin.${origin}`)}</voltgate-badge
    >`;
  }

  private renderAction(entry: MarketplaceEntry) {
    if (entry.status === "incompatible") {
      return html`<span class="error muted" data-testid="incompatible">
        ${t("shell.marketplace.incompatible", { reason: entry.reason ?? "" })}
      </span>`;
    }
    if (entry.status === "installed" || entry.status === "newer-installed") {
      const text = t(`shell.marketplace.status.${entry.status}`, {
        version: entry.installedVersion ?? "",
      });
      return html`<voltgate-badge variant="success" data-testid="status">${text}</voltgate-badge>`;
    }
    const label = entry.status === "update" ? "update" : "install";
    return html`<voltgate-button size="sm" ?disabled=${this.busy} @click=${this.install}
      >${t(`shell.marketplace.${label}`)}</voltgate-button
    >`;
  }

  private install(): void {
    this.dispatchEvent(new CustomEvent("install", { detail: this.entry, bubbles: true }));
  }
}

customElements.define("voltgate-marketplace-entry", MarketplaceEntryCard);
