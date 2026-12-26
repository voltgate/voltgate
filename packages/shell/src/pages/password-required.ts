// Nach der Anmeldung mit einem Startpasswort: „Neues Passwort festlegen“ statt jeder Seite. Bis dahin ist
// die Sitzung nur lesend; der einzige andere Weg ist „Abmelden“.
import { html, LitElement, nothing } from "lit";
import { api } from "../api.js";
import { errorText } from "../errors.js";
import { formText, submitOnEnter } from "../form.js";
import { logout } from "../shell/user-block.js";
import { store, StoreController, t } from "../store.js";
import { formPageStyles } from "../styles.js";
import { validatePassword } from "./setup.js";

export class PasswordRequiredPage extends LitElement {
  static override properties = { error: { state: true }, busy: { state: true } };
  static override styles = formPageStyles;
  declare error: string;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { error: "", busy: false });
  }

  override render() {
    const name = store.info?.session.user?.name ?? "";
    return html`<voltgate-card heading=${t("shell.passwordRequired.title")}>
      <p class="hint">${t("shell.passwordRequired.intro", { name })}</p>
      <form @submit=${this.onSubmit}>
        ${this.field("new")} ${this.field("confirm")}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <voltgate-button variant="primary" type="submit" ?disabled=${this.busy}
          >${t("shell.passwordRequired.submit")}</voltgate-button
        >
        ${submitOnEnter(this.busy)}
      </form>
      <p>
        <voltgate-button variant="link" icon="logout" @click=${this.onLogout}
          >${t("shell.login.logout")}</voltgate-button
        >
      </p>
    </voltgate-card>`;
  }

  private field(name: "new" | "confirm") {
    return html`<label
      >${t(`shell.security.${name}`)}
      <input name=${name} type="password" autocomplete="new-password" required />
    </label>`;
  }

  /** Fehlergrenze: Prüfung und Antwort des Servers als Meldung */
  private async onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const password = formText(data, "new");
    this.error = validatePassword(password, formText(data, "confirm"));
    if (this.error) return;
    this.busy = true;
    try {
      await api("/api/v1/auth/password", { method: "PUT", body: { password } });
      await store.refresh();
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }

  /** Fehlergrenze: Meldung im Formular */
  private readonly onLogout = async () => {
    try {
      await logout();
    } catch (err) {
      this.error = errorText(err);
    }
  };
}

customElements.define("voltgate-password-required", PasswordRequiredPage);
