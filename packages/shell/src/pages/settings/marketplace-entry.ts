// Karte eines Marketplace-Eintrags: Name, Version, Stufe, Hinweis „von Dritten“, Berechtigungen,
// Abhängigkeiten, Status mit Grund; „Installieren“ bzw. „Aktualisieren“ meldet `install`
import type { AddonTier, MarketplaceEntry } from "@voltgate/sdk/schema";
import type { BadgeVariant } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { permissionTexts } from "./addons.js";

export const TIER_VARIANT: Record<AddonTier, BadgeVariant> = {
  official: "info",
  community: "warning",
  "third-party": "warning",
  local: "warning",
};

/** Name und Beschreibung in der Sprache der Shell, sonst en, de oder der Schlüssel */
export function entryText(entry: MarketplaceEntry, field: "name" | "description"): string {
  const texts = entry.texts[store.i18n.locale] ?? entry.texts.en ?? entry.texts.de;
  return texts?.[field] ?? t(entry[field]);
}

/** Optionen der Kanäle für ein `<select>` */
export function channelOptions(selected: string) {
  return (["stable", "beta"] as const).map(
    (id) =>
      html`<option value=${id} ?selected=${selected === id}>
        ${t(`shell.marketplace.channels.${id}`)}
      </option>`,
  );
}

export function isThirdParty(tier: AddonTier): boolean {
  return tier === "community" || tier === "third-party";
}

export class MarketplaceEntryCard extends LitElement {
  static override properties = { entry: { attribute: false }, busy: { type: Boolean } };
  static override styles = [
    pageStyles,
    css`
      .head,
      .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--voltgate-space-2);
      }
      p,
      ul {
        margin: var(--voltgate-space-2) 0;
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
      <p class="hint">${entryText(entry, "description")}</p>
      ${
        isThirdParty(entry.tier)
          ? html`<p class="warning" data-testid="third-party">
              ${t("shell.marketplace.thirdParty")}
            </p>`
          : nothing
      }
      ${this.renderDetails(entry)} ${this.renderAction(entry)}`;
  }

  private renderHead(entry: MarketplaceEntry) {
    return html`<div class="head">
      <strong>${entryText(entry, "name")}</strong>
      <span class="hint">${entry.version}</span>
      <voltgate-badge variant=${TIER_VARIANT[entry.tier]}
        >${t(`core.addon.tier.${entry.tier}`)}</voltgate-badge
      >
      ${entry.channel === "beta" ? html`<voltgate-badge variant="warning">Beta</voltgate-badge>` : nothing}
      <span class="hint">${entry.license}</span>
    </div>`;
  }

  private renderDetails(entry: MarketplaceEntry) {
    const permissions = permissionTexts(entry);
    const dependencies = Object.entries(entry.dependencies);
    return html`${
      permissions.length
        ? html`<ul data-testid="permissions">
            ${permissions.map((text) => html`<li>${text}</li>`)}
          </ul>`
        : nothing
    }
    ${
      dependencies.length
        ? html`<p class="hint" data-testid="dependencies">
            ${t("shell.marketplace.dependencies", {
              list: dependencies.map(([id, range]) => `${id} ${range}`).join(", "),
            })}
          </p>`
        : nothing
    }`;
  }

  private renderAction(entry: MarketplaceEntry) {
    if (entry.status === "incompatible") {
      return html`<p class="error" data-testid="incompatible">
        ${t("shell.marketplace.incompatible", { reason: entry.reason ?? "" })}
      </p>`;
    }
    if (entry.status === "installed" || entry.status === "newer-installed") {
      const text = t(`shell.marketplace.status.${entry.status}`, {
        version: entry.installedVersion ?? "",
      });
      return html`<voltgate-badge variant="success" data-testid="status">${text}</voltgate-badge>`;
    }
    const label = entry.status === "update" ? "update" : "install";
    return html`<div class="actions">
      <voltgate-button variant="primary" ?disabled=${this.busy} @click=${this.install}
        >${t(`shell.marketplace.${label}`)}</voltgate-button
      >
    </div>`;
  }

  private install(): void {
    this.dispatchEvent(new CustomEvent("install", { detail: this.entry, bubbles: true }));
  }
}

customElements.define("voltgate-marketplace-entry", MarketplaceEntryCard);
