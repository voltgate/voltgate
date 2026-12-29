// Karte eines Benutzers (nur Admin): Name als Titel, „Löschen“ (nicht für sich selbst und den letzten
// Admin), Name, Anmeldename, Rolle Admin|User, „Passwort zurücksetzen“ mit einmaliger Anzeige und „Speichern“.
// Meldet `changed` nach jeder Änderung und `deleted` nach dem Löschen.
import type { PasswordReset, UserInfo, UserRole } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { guardedOnce } from "../../errors.js";
import { submitOnEnter } from "../../form.js";
import { loginInput } from "../login.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import "./password-shown.js";
import { roleOptions } from "./users-model.js";

interface Draft {
  name: string;
  login: string;
  role: UserRole;
}

export class UserCard extends LitElement {
  static override properties = {
    user: { attribute: false },
    admins: { type: Number },
    draft: { state: true },
    password: { state: true },
    saved: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .fields {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: var(--voltgate-space-3);
      }
      .foot {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: var(--voltgate-space-2);
        margin-top: var(--voltgate-space-3);
      }
      voltgate-password-shown,
      .note {
        margin-top: var(--voltgate-space-3);
      }
    `,
  ];
  declare user: UserInfo;
  /** Anzahl der Admins (für „letzter Admin“) */
  declare admins: number;
  declare draft: Draft;
  declare password: string;
  declare saved: boolean;
  declare error: string;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { admins: 1, password: "", saved: false, error: "", busy: false });
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const previous = changed.get("user");
    if (changed.has("user") && previous?.id !== this.user.id) this.reset();
  }

  /** Entwurf aus dem gespeicherten Benutzer; die Anzeige des Passworts verschwindet */
  private reset(): void {
    const { name, login, role } = this.user;
    Object.assign(this, { draft: { name, login, role }, password: "", saved: false, error: "" });
  }

  override render() {
    return html`<voltgate-card heading=${this.user.name} data-testid="user-card">
      ${this.renderDelete()}
      <form id="user" @submit=${this.onSave}>
        <div class="fields">${this.renderName()} ${this.renderLogin()}</div>
        ${this.renderRole()} ${submitOnEnter(this.busy)}
      </form>
      ${this.renderAdminNote()}
      <slot></slot>
      ${
        this.password
          ? html`<voltgate-password-shown password=${this.password} name=${this.user.name}>
            </voltgate-password-shown>`
          : nothing
      }
      ${this.renderFoot()}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </voltgate-card>`;
  }

  private renderName() {
    return html`<label
      >${t("shell.users.name")}
      <input
        name="name"
        maxlength="80"
        required
        .value=${this.draft.name}
        @input=${(e: Event) => this.edit({ name: (e.target as HTMLInputElement).value })}
      />
    </label>`;
  }

  private renderLogin() {
    return html`<label
      @input=${(e: Event) => this.edit({ login: (e.target as HTMLInputElement).value })}
      >${t("shell.users.login")} ${loginInput("off", false, this.draft.login)}
    </label>`;
  }

  private renderRole() {
    const lastAdmin = this.user.role === "admin" && this.admins <= 1;
    return html`<label
      >${t("shell.account.role")}
      <voltgate-mode-switch
        .options=${roleOptions(t)}
        value=${this.draft.role}
        label=${t("shell.account.role")}
        ?disabled=${lastAdmin}
        @voltgate-change=${(e: CustomEvent<{ value: UserRole }>) => this.edit({ role: e.detail.value })}
      ></voltgate-mode-switch>
      ${lastAdmin ? html`<small>${t("core.error.last-admin")}</small>` : nothing}
    </label>`;
  }

  private renderAdminNote() {
    if (this.draft.role !== "admin") return nothing;
    return html`<p class="note">${t("shell.users.adminNote")}</p>`;
  }

  private renderDelete() {
    const reason = this.deleteBlocked();
    return html`<voltgate-button
      slot="actions"
      variant="danger"
      size="sm"
      icon="trash"
      ?disabled=${reason !== "" || this.busy}
      title=${reason}
      @click=${() => void guardedOnce(this, () => this.deleteUser())}
      >${t("shell.users.delete")}</voltgate-button
    >`;
  }

  /** Grund, warum Löschen nicht geht, oder "" */
  private deleteBlocked(): string {
    if (store.info?.session.user?.id === this.user.id) return t("core.error.self-delete");
    if (this.user.role === "admin" && this.admins <= 1) return t("core.error.last-admin");
    return "";
  }

  private renderFoot() {
    return html`<div class="foot">
        <voltgate-button
          size="sm"
          icon="key"
          ?disabled=${this.busy}
          @click=${() => void guardedOnce(this, () => this.resetPassword())}
          >${t("shell.users.resetPassword")}</voltgate-button
        >
        <voltgate-button size="sm" variant="primary" ?disabled=${this.busy} @click=${this.submit}
          >${t("shell.save")}</voltgate-button
        >
      </div>
      ${this.saved ? html`<p class="success" role="status">${t("shell.users.saved")}</p>` : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}`;
  }

  private edit(changes: Partial<Draft>): void {
    this.draft = { ...this.draft, ...changes };
    this.saved = false;
  }

  private readonly submit = () => {
    this.renderRoot.querySelector<HTMLFormElement>("form#user")?.requestSubmit();
  };

  private readonly onSave = (event: SubmitEvent) => {
    event.preventDefault();
    void guardedOnce(this, () => this.save());
  };

  /** Stammdaten speichern; Freigaben speichert die Karte über das Ereignis `save` selbst */
  private async save(): Promise<void> {
    const body = { ...this.draft, name: this.draft.name.trim(), login: this.draft.login.trim() };
    const saved = await api<UserInfo>(`/api/v1/users/${this.user.id}`, { method: "PUT", body });
    const extra = new CustomEvent<{ id: number; wait: Promise<void>[] }>("save", {
      detail: { id: saved.id, wait: [] },
    });
    this.dispatchEvent(extra);
    await Promise.all(extra.detail.wait);
    this.saved = true;
    this.dispatchEvent(new CustomEvent("changed"));
  }

  private async confirm(prefix: string, danger: boolean): Promise<boolean> {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog.ask({
      heading: t(`shell.users.${prefix}Title`, { name: this.user.name }),
      body: t(`shell.users.${prefix}Body`, { name: this.user.name }),
      confirm: t(`shell.users.${prefix}`),
      danger,
    });
  }

  private async resetPassword(): Promise<void> {
    if (!(await this.confirm("resetPassword", false))) return;
    const url = `/api/v1/users/${this.user.id}/password`;
    this.password = (await api<PasswordReset>(url, { method: "POST" })).password;
    this.dispatchEvent(new CustomEvent("changed"));
  }

  private async deleteUser(): Promise<void> {
    if (!(await this.confirm("delete", true))) return;
    await api(`/api/v1/users/${this.user.id}`, { method: "DELETE" });
    this.dispatchEvent(new CustomEvent("deleted"));
  }
}

customElements.define("voltgate-user-card", UserCard);
