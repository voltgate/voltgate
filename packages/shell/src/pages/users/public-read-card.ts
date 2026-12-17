// Karte „Ohne Anmeldung“: Schalter „Lesen ohne Anmeldung“ (`security.publicRead`)
import type { SecuritySettings } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

export class PublicReadCard extends LitElement {
  static override properties = { error: { state: true } };
  static override styles = [pageStyles, cardStyles];
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.error = "";
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.users.anonymous")} data-testid="public-read">
      <div class="li">
        <voltgate-toggle
          label=${t("shell.security.publicRead")}
          .checked=${live(store.info?.publicRead ?? true)}
          @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) =>
            void guarded(this, () => this.save(e.detail.checked))}
        ></voltgate-toggle>
        <div class="t">
          <span class="name">${t("shell.security.publicRead")}</span>
          <small>${t("shell.security.publicReadHint")}</small>
        </div>
      </div>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private async save(publicRead: boolean): Promise<void> {
    try {
      const body = { publicRead };
      await api<SecuritySettings>("/api/v1/settings/security", { method: "PUT", body });
    } catch (err) {
      // Schalter zurück auf den gespeicherten Stand, die Meldung zeigt `guarded`
      this.requestUpdate();
      throw err;
    }
    await store.refresh();
  }
}

customElements.define("voltgate-public-read-card", PublicReadCard);
