// Dialog „Passwort ändern“: aktuelles und neues Passwort (zweimal); danach sind andere Sitzungen
// abgemeldet. Meldet `changed` und schließt sich.
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guardedOnce } from "../../errors.js";
import { formText, submitOnEnter } from "../../form.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { validatePassword } from "../setup.js";

export class PasswordDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = pageStyles;
  declare open: boolean;
  declare error: string;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { open: false, error: "", busy: false });
  }

  override render() {
    return html`<voltgate-dialog
      ?open=${this.open}
      width="440"
      heading=${t("shell.security.password")}
      @voltgate-close=${this.close}
    >
      <form id="password" @submit=${this.onSubmit}>
        ${this.field("current", "current-password")} ${this.field("new", "new-password")}
        ${this.field("confirm", "new-password")}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${submitOnEnter(this.busy)}
      </form>
      <voltgate-button slot="actions" @click=${this.close}>${t("shell.cancel")}</voltgate-button>
      <voltgate-button slot="actions" variant="primary" @click=${this.submit}
        >${t("shell.security.change")}</voltgate-button
      >
    </voltgate-dialog>`;
  }

  private field(name: string, autocomplete: string) {
    return html`<label
      >${t(`shell.security.${name}`)}
      <input name=${name} type="password" autocomplete=${autocomplete} required />
    </label>`;
  }

  private form(): HTMLFormElement | null {
    return this.renderRoot.querySelector<HTMLFormElement>("form#password");
  }

  private readonly submit = () => {
    this.form()?.requestSubmit();
  };

  /** Fehlergrenze: Prüfung und Antwort des Servers als Meldung im Dialog */
  private async onSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const password = formText(data, "new");
    this.error = validatePassword(password, formText(data, "confirm"));
    if (this.error) return;
    await guardedOnce(this, async () => {
      const body = { current: formText(data, "current"), password };
      await api("/api/v1/auth/password", { method: "PUT", body });
      this.close();
      this.dispatchEvent(new CustomEvent("changed"));
    });
  }

  private readonly close = () => {
    this.form()?.reset();
    this.error = "";
    this.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
  };
}

customElements.define("voltgate-password-dialog", PasswordDialog);
