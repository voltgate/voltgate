// Anmeldung mit Anmeldename (Groß-/Kleinschreibung egal) und Passwort; nach dem Import eines
// Backups mit Benutzern steht oben der Hinweis, voltgate neu zu starten
import { html, LitElement } from "lit";
import { api } from "../api.js";
import { formText, submitOnEnter } from "../form.js";
import { errorText } from "../errors.js";
import { currentPath, navigate } from "../router.js";
import { START_PATH } from "../routes.js";
import { store, StoreController, t } from "../store.js";
import { formPageStyles } from "../styles.js";

/** Merker im Tab (sessionStorage) für den Hinweis nach dem Import */
const NOTICE_KEY = "voltgate.backupImported";

export function setLoginNotice(): void {
  sessionStorage.setItem(NOTICE_KEY, "1");
}

export class LoginPage extends LitElement {
  static override properties = { error: { state: true }, busy: { state: true } };
  static override styles = formPageStyles;
  declare error: string;
  declare busy: boolean;
  private readonly imported = sessionStorage.getItem(NOTICE_KEY) === "1";

  constructor() {
    super();
    new StoreController(this);
    this.error = "";
    this.busy = false;
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.login.title")}>
      ${this.imported ? html`<voltgate-banner variant="warning" data-testid="login-notice">${t("shell.backup.relogin")}</voltgate-banner>` : ""}
      <form @submit=${this.onSubmit}>
        <label>${t("shell.login.login")} ${loginInput("username", true)} </label>
        <label
          >${t("shell.login.password")}
          <input name="password" type="password" autocomplete="current-password" required />
        </label>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ""}
        <voltgate-button variant="primary" type="submit" ?disabled=${this.busy}
          >${t("shell.login.submit")}</voltgate-button
        >
        ${submitOnEnter(this.busy)}
      </form>
    </voltgate-card>`;
  }

  private async onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const body = { login: formText(data, "login").trim(), password: formText(data, "password") };
    this.busy = true;
    try {
      await api("/api/v1/auth/login", { method: "POST", body });
      sessionStorage.removeItem(NOTICE_KEY);
      await store.refresh();
      if (currentPath() === "/login") navigate(START_PATH);
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }
}

/** Feld „Anmeldename“: ohne Autokorrektur und Großschreibung (Telefone) */
export function loginInput(autocomplete: string, autofocus = false, value = "") {
  return html`<input
    name="login"
    type="text"
    autocomplete=${autocomplete}
    autocapitalize="none"
    spellcheck="false"
    maxlength="64"
    .value=${value}
    ?autofocus=${autofocus}
    required
  />`;
}

customElements.define("voltgate-login-page", LoginPage);
