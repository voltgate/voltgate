// Reiter „Installiert“: Banner mit verfügbaren Updates, Tabelle gruppiert nach Kategorie mit Herkunft,
// Version, Geräten und Schalter „Aktiv“; die Zeile und ⚙ führen zur Seite des Addons.
// Änderungen meldet der Reiter mit `voltgate-addon-replace` bzw. `voltgate-addons-reload`.
import type { AddonInfo, AddonState } from "@voltgate/sdk/schema";
import { tableStyles, type BadgeVariant } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText } from "../../errors.js";
import { navigate } from "../../router.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import "../../release-notes-dialog.js";
import { reloadEvent, replaceEvent, setAddonEnabled, updateAddon } from "./addon-actions.js";
import { categoryIcon, groupAddons, originOf, updatesOf, type AddonGroup } from "./addon-model.js";
import { cardStyles } from "../../card-styles.js";

/** Zustände, die neben dem Schalter einen Hinweis brauchen */
const STATE_VARIANT: Partial<Record<AddonState, BadgeVariant>> = {
  starting: "info",
  restarting: "warning",
  failed: "danger",
  stopped: "neutral",
};

export class AddonsInstalled extends LitElement {
  static override properties = {
    addons: { attribute: false },
    counts: { attribute: false },
    busy: { state: true },
    notesOpen: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    tableStyles,
    cardStyles,
    css`
      tbody tr:not(.grp) {
        cursor: pointer;
      }
      tbody tr:not(.grp):hover td {
        background: var(--voltgate-color-surface-sunken);
      }
      a.open {
        display: inline-flex;
        color: var(--voltgate-color-muted);
      }
    `,
  ];
  declare addons: AddonInfo[];
  declare counts: Map<string, number>;
  declare busy: boolean;
  /** Dialog „Release-Hinweise“ des einen Updates offen */
  declare notesOpen: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.addons = [];
    this.counts = new Map();
    this.busy = false;
    this.notesOpen = false;
    this.error = "";
  }

  override render() {
    return html`<div class="stack">
      ${this.renderUpdates()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-card>${this.renderTable()}</voltgate-card>
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </div>`;
  }

  /** Ein Update mit „Aktualisieren“, mehrere als Links auf die Seiten der Addons */
  private renderUpdates() {
    const updates = updatesOf(this.addons);
    if (updates.length === 0) return nothing;
    const text = (addon: AddonInfo) => `${t(addon.name)} ${addon.version} → ${addon.update}`;
    const single = updates.length === 1 ? updates[0] : undefined;
    return html`<voltgate-banner variant="warning" data-testid="updates">
      <voltgate-icon slot="icon" name="download"></voltgate-icon>
      <strong
        >${t(updates.length === 1 ? "shell.addons.updateOne" : "shell.addons.updateMany", { count: updates.length })}</strong
      >
      ${single ? text(single) : updates.map((a, i) => html`${i ? ", " : ""}<a href="#/addons/${a.id}">${text(a)}</a>`)}
      ${single?.updateNotes ? this.renderNotes(single, single.updateNotes) : nothing}
      ${single ? this.renderUpdateButton(single) : nothing}
    </voltgate-banner>`;
  }

  /** „Release-Hinweise“ vor „Aktualisieren“ samt Dialog */
  private renderNotes(addon: AddonInfo, notes: string) {
    const heading = t("shell.addons.notesOf", { name: t(addon.name), version: addon.update ?? "" });
    return html`<voltgate-button
        slot="actions"
        size="sm"
        variant="secondary"
        @click=${() => (this.notesOpen = true)}
        >${t("shell.addons.notes")}</voltgate-button
      >
      <voltgate-release-notes-dialog
        ?open=${this.notesOpen}
        heading=${heading}
        .notes=${notes}
        @voltgate-close=${() => (this.notesOpen = false)}
      ></voltgate-release-notes-dialog>`;
  }

  private renderUpdateButton(addon: AddonInfo) {
    return html`<voltgate-button
      slot="actions"
      size="sm"
      ?disabled=${this.busy}
      @click=${() => void this.run(async () => this.runUpdate(addon))}
      >${t("shell.addons.updateNow")}</voltgate-button
    >`;
  }

  private renderTable() {
    if (this.addons.length === 0) return html`<p class="hint">${t("shell.addons.empty")}</p>`;
    const heads = ["addon", "origin", "version", "devices", "enabled"];
    return html`<div class="table-wrap">
      <table class="table" data-testid="addons">
        <thead>
          <tr>
            ${heads.map((key) => html`<th>${t(`shell.addons.column.${key}`)}</th>`)}
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${groupAddons(this.addons).map((group) => this.renderGroup(group))}
        </tbody>
      </table>
    </div>`;
  }

  private renderGroup(group: AddonGroup) {
    return html`<tr class="grp">
        <td colspan="6">${t(`shell.addons.category.${group.category}`)}</td>
      </tr>
      ${group.addons.map((addon) => this.renderRow(addon))}`;
  }

  private renderRow(addon: AddonInfo) {
    const { origin, variant } = originOf(addon);
    return html`<tr data-addon=${addon.id} @click=${(e: Event) => this.open(e, addon)}>
      <td>${this.renderName(addon)}</td>
      <td>
        <voltgate-badge variant=${variant}>${t(`shell.addons.origin.${origin}`)}</voltgate-badge>
      </td>
      <td class="num" data-testid="version">${addon.version}</td>
      <td>${devicesText(this.counts.get(addon.id) ?? 0)}</td>
      <td data-control>${this.renderSwitch(addon)}</td>
      <td>
        <a class="open" href="#/addons/${addon.id}" aria-label=${t("shell.addons.settings")}>
          <voltgate-icon name="sliders" size="16"></voltgate-icon>
        </a>
      </td>
    </tr>`;
  }

  private renderName(addon: AddonInfo) {
    const variant = STATE_VARIANT[addon.status.state];
    return html`<div class="dn">
      <span class="di"
        ><voltgate-icon name=${categoryIcon(addon.categories)} size="16"></voltgate-icon
      ></span>
      <div>
        <span class="row">
          <span class="name">${t(addon.name)}</span>
          ${addon.update ? html`<voltgate-badge variant="warning">${t("shell.addons.updateBadge", { version: addon.update })}</voltgate-badge>` : nothing}
          ${variant ? html`<voltgate-badge variant=${variant} data-testid="state">${t(`core.addon.state.${addon.status.state}`)}</voltgate-badge>` : nothing}
        </span>
        <small>${t(addon.description)}</small>
        ${addon.status.error ? html`<small class="error" data-testid="addon-error">${addon.status.error}</small>` : nothing}
      </div>
    </div>`;
  }

  private renderSwitch(addon: AddonInfo) {
    if (addon.required) return html`<span class="muted">${t("shell.addons.required")}</span>`;
    return html`<voltgate-toggle
      data-testid="enabled"
      label=${t("shell.addons.enabled")}
      .checked=${live(addon.enabled)}
      @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) =>
        void this.run(async () => this.toggle(addon, e))}
    ></voltgate-toggle>`;
  }

  /** Klick auf die Zeile öffnet die Seite des Addons, außer am Schalter und an Links */
  private open(event: Event, addon: AddonInfo): void {
    const inside = event
      .composedPath()
      .some((el) => el instanceof Element && el.matches("[data-control], a"));
    if (!inside) navigate(`/addons/${addon.id}`);
  }

  /** Bei Abbruch setzt `live` den Schalter beim nächsten Rendern zurück */
  private async toggle(addon: AddonInfo, event: CustomEvent<{ checked: boolean }>) {
    const updated = await setAddonEnabled(this.dialog(), addon, event.detail.checked);
    if (updated) this.dispatchEvent(replaceEvent(updated));
    else this.requestUpdate();
  }

  private async runUpdate(addon: AddonInfo): Promise<void> {
    if (await updateAddon(this.dialog(), addon)) this.dispatchEvent(reloadEvent());
  }

  private dialog(): ConfirmDialog {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog;
  }

  /** Fehlergrenze der Aktionen: Meldung über der Tabelle */
  private async run(action: () => Promise<void>): Promise<void> {
    this.busy = true;
    try {
      this.error = "";
      await action();
    } catch (err) {
      this.error = errorText(err);
      this.dispatchEvent(reloadEvent());
    } finally {
      this.busy = false;
    }
  }
}

/** „1 Gerät“, „N Geräte“ bzw. „–“ */
export function devicesText(count: number): string {
  if (count === 0) return "–";
  return t(count === 1 ? "shell.addons.deviceOne" : "shell.addons.deviceMany", { count });
}

customElements.define("voltgate-addons-installed", AddonsInstalled);
