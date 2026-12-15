// Sicherheit: Passwort ändern, Lesen ohne Anmeldung, API-Tokens
import type { SecuritySettings } from "@voltgate/sdk/schema";
import { html, LitElement } from "lit";
import { api } from "../../api.js";
import { formText } from "../../form.js";
import { errorText } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { validatePassword } from "../setup.js";
import "./tokens.js";

export class SecuritySettingsPage extends LitElement {
  static override styles = pageStyles;

  constructor() {
    super();
    new StoreController(this);
  }

  override render() {
    return html`<div class="stack">
      <voltgate-public-read></voltgate-public-read>
      <voltgate-password-form></voltgate-password-form>
      <voltgate-token-list></voltgate-token-list>
    </div>`;
  }
}

/** Schalter `publicRead` */
export class PublicReadSetting extends LitElement {
  static override properties = { error: { state: true } };
  static override styles = pageStyles;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.error = "";
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.security.publicRead")}>
      <p class="hint">${t("shell.security.publicReadHint")}</p>
      <label class="inline">
        <input
          type="checkbox"
          name="publicRead"
          .checked=${store.info?.publicRead ?? true}
          @change=${this.onChange}
        />
        ${t("shell.security.publicRead")}
      </label>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ""}
    </voltgate-card>`;
  }

  private async onChange(event: Event): Promise<void> {
    const publicRead = (event.target as HTMLInputElement).checked;
    try {
      await api<SecuritySettings>("/api/v1/settings/security", {
        method: "PUT",
        body: { publicRead },
      });
      await store.refresh();
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

/** Passwort ändern; danach sind andere Sitzungen abgemeldet */
export class PasswordForm extends LitElement {
  static override properties = { error: { state: true }, done: { state: true } };
  static override styles = pageStyles;
  declare error: string;
  declare done: boolean;

  constructor() {
    super();
    new StoreController(this);
    this.error = "";
    this.done = false;
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.security.password")}>
      <form @submit=${this.onSubmit}>
        ${this.field("current", "current-password")} ${this.field("new", "new-password")}
        ${this.field("confirm", "new-password")}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ""}
        ${this.done ? html`<p class="success">${t("shell.security.changed")}</p>` : ""}
        <voltgate-button type="submit">${t("shell.security.change")}</voltgate-button>
      </form>
    </voltgate-card>`;
  }

  private field(name: string, autocomplete: string) {
    return html`<label
      >${t(`shell.security.${name}`)}
      <input name=${name} type="password" autocomplete=${autocomplete} required />
    </label>`;
  }

  private async onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const data = new FormData(form);
    const password = formText(data, "new");
    this.done = false;
    this.error = validatePassword(password, formText(data, "confirm"));
    if (this.error) return;
    try {
      await api("/api/v1/auth/password", {
        method: "PUT",
        body: { current: formText(data, "current"), password },
      });
      form.reset();
      this.done = true;
    } catch (err) {
      this.error = errorText(err);
    }
  }
}

customElements.define("voltgate-settings-security", SecuritySettingsPage);
customElements.define("voltgate-public-read", PublicReadSetting);
customElements.define("voltgate-password-form", PasswordForm);
