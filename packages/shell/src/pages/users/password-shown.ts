// Einmalige Anzeige eines Startpassworts (Anlegen, Zurücksetzen) mit „Kopieren“. Der Wert kommt vom
// Elternelement und liegt nur in dessen Zustand; er wird beim Schließen dort gelöscht.
import { css, html, LitElement, nothing } from "lit";
import { StoreController, t } from "../../store.js";

export class PasswordShown extends LitElement {
  static override properties = {
    password: { type: String },
    name: { type: String },
    copied: { state: true },
  };
  static override styles = css`
    :host {
      display: block;
      padding: var(--voltgate-space-3) var(--voltgate-layout-gap);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-note-bg);
    }
    small {
      display: block;
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-hint);
    }
    .value {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--voltgate-space-2) var(--voltgate-space-3);
      margin: var(--voltgate-space-1) 0;
    }
    code {
      font-family: var(--voltgate-font-family-mono);
      font-size: 17px;
      font-weight: 600;
      user-select: all;
      word-break: break-all;
    }
  `;
  declare password: string;
  /** Name des Benutzers für den Hinweis „… ändert es bei der ersten Anmeldung“ */
  declare name: string;
  declare copied: boolean;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { password: "", name: "", copied: false });
  }

  override render() {
    return html`<small>${t("shell.users.passwordOnce")}</small>
      <div class="value">
        <code data-testid="start-password">${this.password}</code>
        ${this.renderCopy()}
      </div>
      <small>${t("shell.users.passwordChangeHint", { name: this.name })}</small>`;
  }

  /** Clipboard API gibt es nur im sicheren Kontext (https oder localhost) */
  private renderCopy() {
    if (!window.isSecureContext || !navigator.clipboard) return nothing;
    return html`<voltgate-button size="sm" @click=${this.copy}
      >${t(this.copied ? "shell.users.copied" : "shell.users.copy")}</voltgate-button
    >`;
  }

  private readonly copy = async () => {
    try {
      await navigator.clipboard.writeText(this.password);
      this.copied = true;
    } catch {
      // Ohne Berechtigung bleibt das Feld zum Markieren; keine Meldung nötig
      this.copied = false;
    }
  };
}

customElements.define("voltgate-password-shown", PasswordShown);
