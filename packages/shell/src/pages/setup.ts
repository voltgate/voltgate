// Erster Start: ersten Admin mit Name, Anmeldename und Passwort anlegen; danach ist er angemeldet
import { MIN_PASSWORD_LENGTH } from "@voltgate/sdk/internal";
import type { SetupBody } from "@voltgate/sdk/schema";
import { html, LitElement } from "lit";
import { api } from "../api.js";
import { formText, submitOnEnter } from "../form.js";
import { loginInput } from "./login.js";
import { errorText } from "../errors.js";
import { navigate } from "../router.js";
import { START_PATH } from "../routes.js";
import { store, StoreController, t } from "../store.js";
import { formPageStyles } from "../styles.js";

export class SetupPage extends LitElement {
  static override properties = { error: { state: true }, busy: { state: true } };
  static override styles = formPageStyles;
  declare error: string;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    this.error = "";
    this.busy = false;
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.setup.title")}>
      <p class="hint">${t("shell.setup.intro")}</p>
      <form @submit=${this.onSubmit}>
        ${this.renderAccount()} ${this.renderPassword()}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ""}
        <voltgate-button variant="primary" type="submit" ?disabled=${this.busy}
          >${t("shell.setup.submit")}</voltgate-button
        >
        ${submitOnEnter(this.busy)}
      </form>
    </voltgate-card>`;
  }

  /** Name und Anmeldename, vorbelegt mit „Admin“ und `admin` */
  private renderAccount() {
    return html`<label
        >${t("shell.setup.name")}
        <input name="name" type="text" autocomplete="name" maxlength="80" value="Admin" required />
      </label>
      <label
        >${t("shell.setup.login")} ${loginInput("username", false, "admin")}
        <small>${t("shell.setup.loginHint")}</small>
      </label>`;
  }

  private renderPassword() {
    return html`<label
        >${t("shell.setup.password", { min: MIN_PASSWORD_LENGTH })}
        <input name="password" type="password" autocomplete="new-password" required />
      </label>
      <label
        >${t("shell.setup.confirm")}
        <input name="confirm" type="password" autocomplete="new-password" required />
      </label>`;
  }

  private async onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const password = formText(data, "password");
    this.error = validatePassword(password, formText(data, "confirm"));
    if (this.error) return;
    await this.setup({
      name: formText(data, "name").trim(),
      login: formText(data, "login").trim(),
      password,
    });
  }

  /** Fehlergrenze: Antwort des Servers als Meldung */
  private async setup(body: SetupBody): Promise<void> {
    this.busy = true;
    try {
      await api("/api/v1/auth/setup", { method: "POST", body });
      await store.refresh();
      navigate(START_PATH);
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }
}

/** Leerer Text heißt gültig */
export function validatePassword(password: string, confirm: string): string {
  if (password.length < MIN_PASSWORD_LENGTH) return t("shell.setup.tooShort");
  if (password !== confirm) return t("shell.setup.mismatch");
  return "";
}

customElements.define("voltgate-setup-page", SetupPage);
