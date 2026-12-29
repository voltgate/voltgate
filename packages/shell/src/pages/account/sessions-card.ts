// Karte „Sitzungen“ in „Mein Konto“ (Entwurf A, `m_account`): eigene Anmeldungen mit Gerät, Browser
// und letzter Aktivität; andere einzeln oder alle auf einmal abmelden. Abgemeldete Fenster verlieren
// ihre Sitzung sofort (auch offene WebSockets).
import type { LoginSessionEntry, LoginSessionList } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { guarded, guardedOnce } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { timezone } from "../../view-context.js";
import { sessionLabel, sessionStatus } from "./sessions-model.js";

const NS = "shell.account.sessions";
const URL = "/api/v1/auth/sessions";

export class SessionsCard extends LitElement {
  static override properties = {
    sessions: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = cardStyles;
  declare sessions: LoginSessionEntry[] | undefined;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { sessions: undefined, busy: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, () => this.load());
  }

  override render() {
    const sessions = this.sessions ?? [];
    return html`<voltgate-card heading=${t(`${NS}.title`)} data-testid="sessions">
      ${sessions.length > 1 ? this.renderEndOthers() : nothing}
      <div class="list">${sessions.map((session) => this.renderSession(session))}</div>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderEndOthers() {
    return html`<voltgate-button
      slot="actions"
      variant="link"
      size="sm"
      data-testid="end-others"
      ?disabled=${this.busy}
      @click=${() => void this.end(`${URL}?others=true`)}
      >${t(`${NS}.endOthers`)}</voltgate-button
    >`;
  }

  private renderSession(session: LoginSessionEntry) {
    const label = sessionLabel(session, t);
    const clock = { now: Date.now(), timezone: timezone(), locale: store.i18n.locale };
    return html`<div class="li" data-session=${session.id} ?data-current=${session.current}>
      <div class="t">
        <b>${label}</b>
        <small>${sessionStatus(session, clock, t)}</small>
      </div>
      ${session.current ? nothing : this.renderEnd(session)}
    </div>`;
  }

  private renderEnd(session: LoginSessionEntry) {
    return html`<voltgate-button
      size="sm"
      ?disabled=${this.busy}
      @click=${() => void this.end(`${URL}/${encodeURIComponent(session.id)}`)}
      >${t(`${NS}.end`)}</voltgate-button
    >`;
  }

  /** Abmelden (eine bzw. alle anderen), danach die Liste neu */
  private end(url: string): Promise<void> {
    return guardedOnce(this, async () => {
      await api(url, { method: "DELETE" });
      await this.load();
    });
  }

  private async load(): Promise<void> {
    this.sessions = (await api<LoginSessionList>(URL)).sessions;
  }
}

customElements.define("voltgate-sessions-card", SessionsCard);
