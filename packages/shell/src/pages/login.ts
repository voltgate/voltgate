// Anmeldung mit dem Admin-Passwort
import { html, LitElement } from "lit";
import { api } from "../api.js";
import { formText } from "../form.js";
import { errorText } from "../errors.js";
import { currentPath, navigate } from "../router.js";
import { START_PATH } from "../routes.js";
import { store, StoreController, t } from "../store.js";
import { pageStyles } from "../styles.js";

export class LoginPage extends LitElement {
  static override properties = { error: { state: true }, busy: { state: true } };
  static override styles = pageStyles;
  declare error: string;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    this.error = "";
    this.busy = false;
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.login.title")}>
      <form @submit=${this.onSubmit}>
        <label
          >${t("shell.login.password")}
          <input
            name="password"
            type="password"
            autocomplete="current-password"
            required
            autofocus
          />
        </label>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ""}
        <voltgate-button variant="primary" type="submit" ?disabled=${this.busy}
          >${t("shell.login.submit")}</voltgate-button
        >
      </form>
    </voltgate-card>`;
  }

  private async onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const password = formText(new FormData(event.target as HTMLFormElement), "password");
    this.busy = true;
    try {
      await api("/api/v1/auth/login", { method: "POST", body: { password } });
      await store.refresh();
      if (currentPath() === "/login") navigate(START_PATH);
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }
}

customElements.define("voltgate-login-page", LoginPage);
