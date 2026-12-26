// Dialog „Benutzer anlegen“ (mobil Vollbild): Name, Anmeldename (aus dem Namen vorgeschlagen) und Rolle;
// danach das Startpasswort genau einmal und „Weiter: Geräte freigeben“ (User) bzw. „Fertig“ (Admin).
// Das Passwort liegt nur im Zustand dieses Dialogs und verschwindet beim Schließen.
import type { UserCreated, UserRole } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guardedOnce } from "../../errors.js";
import { formText, submitOnEnter } from "../../form.js";
import { navigate } from "../../router.js";
import { userPath } from "../../routes.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { loginInput } from "../login.js";
import "./password-shown.js";
import { roleOptions, suggestLogin } from "./users-model.js";

export class UserDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    role: { state: true },
    login: { state: true },
    created: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = pageStyles;
  declare open: boolean;
  declare role: UserRole;
  declare login: string;
  declare created: UserCreated | undefined;
  declare error: string;
  declare busy: boolean;
  /** Anmeldename von Hand geändert: dann folgt er dem Namen nicht mehr */
  private loginEdited = false;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { open: false, role: "user", login: "", created: undefined, error: "" });
    this.busy = false;
  }

  override render() {
    return html`<voltgate-dialog
      ?open=${this.open}
      full
      width="480"
      heading=${t("shell.users.createTitle")}
      @voltgate-close=${this.close}
    >
      ${this.created ? this.renderCreated(this.created) : this.renderForm()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.renderActions()}
    </voltgate-dialog>`;
  }

  private renderForm() {
    return html`<form id="create-user" @submit=${this.onSubmit}>
      <label
        >${t("shell.users.name")}<input name="name" maxlength="80" required @input=${this.onName}
      /></label>
      <label @input=${this.onLogin}
        >${t("shell.users.login")} ${loginInput("off", false, this.login)}</label
      >
      ${this.renderRole()} ${submitOnEnter(this.busy)}
    </form>`;
  }

  private renderRole() {
    return html`<label
      >${t("shell.account.role")}
      <voltgate-mode-switch
        .options=${roleOptions(t)}
        value=${this.role}
        label=${t("shell.account.role")}
        @voltgate-change=${(e: CustomEvent<{ value: UserRole }>) => (this.role = e.detail.value)}
      ></voltgate-mode-switch>
      <small>${t(`shell.users.roleHint.${this.role}`)}</small>
    </label>`;
  }

  private renderCreated(created: UserCreated) {
    return html`<voltgate-password-shown password=${created.password} name=${created.user.name}>
    </voltgate-password-shown>`;
  }

  private renderActions() {
    if (this.created) {
      const label = this.created.user.role === "user" ? "shell.users.toGrants" : "shell.users.done";
      return html`<voltgate-button slot="actions" variant="primary" @click=${this.finish}
        >${t(label)}</voltgate-button
      >`;
    }
    return html`<voltgate-button slot="actions" @click=${this.close}
        >${t("shell.cancel")}</voltgate-button
      >
      <voltgate-button slot="actions" variant="primary" @click=${this.submit}
        >${t("shell.users.createSubmit")}</voltgate-button
      >`;
  }

  private readonly onName = (event: Event) => {
    if (!this.loginEdited) this.login = suggestLogin((event.target as HTMLInputElement).value);
  };

  private readonly onLogin = (event: Event) => {
    this.loginEdited = true;
    this.login = (event.target as HTMLInputElement).value;
  };

  private readonly submit = () => {
    this.renderRoot.querySelector<HTMLFormElement>("form#create-user")?.requestSubmit();
  };

  private readonly onSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    const data = new FormData(event.target as HTMLFormElement);
    const body = { name: formText(data, "name").trim(), login: this.login.trim(), role: this.role };
    void guardedOnce(this, async () => {
      this.created = await api<UserCreated>("/api/v1/users", { method: "POST", body });
      this.dispatchEvent(new CustomEvent("created"));
    });
  };

  /** Zum neuen Benutzer (User: Freigaben setzen) */
  private readonly finish = () => {
    const id = this.created?.user.id;
    this.close();
    if (id !== undefined) navigate(userPath(id));
  };

  private readonly close = () => {
    this.renderRoot.querySelector<HTMLFormElement>("form#create-user")?.reset();
    Object.assign(this, { role: "user", login: "", created: undefined, error: "" });
    this.loginEdited = false;
    this.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
  };
}

customElements.define("voltgate-user-dialog", UserDialog);
