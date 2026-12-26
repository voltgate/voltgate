// Karte „Eigene Domain“: Namen, unter denen voltgate außer IP-Adresse und LAN-Namen antwortet
// (`allowedHosts`, gilt sofort). Einträge aus config.json stehen dabei, lassen sich hier aber nicht ändern.
import type { SecuritySettings } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import "../../confirm-dialog.js";
import { guarded, guardedOnce } from "../../errors.js";
import { formText } from "../../form.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { hostFromInput } from "./hosts-model.js";

const PATH = "/api/v1/settings/security";

export class HostsCard extends LitElement {
  static override properties = {
    settings: { state: true },
    error: { state: true },
    busy: { state: true },
  };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .li .t {
        overflow-wrap: anywhere;
      }
      form {
        margin-top: var(--voltgate-space-3);
      }
      form voltgate-button {
        justify-self: start;
      }
    `,
  ];
  declare settings: SecuritySettings | undefined;
  declare error: string;
  declare busy: boolean;

  constructor() {
    super();
    new StoreController(this);
    this.settings = undefined;
    this.error = "";
    this.busy = false;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, async () => {
      this.settings = await api<SecuritySettings>(PATH);
    });
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.hosts.title")} data-testid="hosts">
      <p class="hint">${t("shell.hosts.hint")}</p>
      ${this.settings ? this.renderContent(this.settings) : nothing}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </voltgate-card>`;
  }

  private renderContent({ allowedHosts, configHosts }: SecuritySettings) {
    return html`<div class="list">
        ${allowedHosts.map((host) => this.renderHost(host, this.renderRemove(host)))}
        ${configHosts.map((host) =>
          this.renderHost(host, html`<small>${t("shell.hosts.fromConfig")}</small>`),
        )}
      </div>
      ${this.renderAddForm()}`;
  }

  private renderAddForm() {
    return html`<form @submit=${this.add}>
      <label
        >${t("shell.hosts.name")}
        <input
          name="host"
          required
          autocapitalize="none"
          autocomplete="off"
          spellcheck="false"
          placeholder="voltgate.example.org"
        />
      </label>
      <voltgate-button type="submit" size="sm" ?disabled=${this.busy}
        >${t("shell.hosts.add")}</voltgate-button
      >
    </form>`;
  }

  private renderHost(host: string, action: unknown) {
    return html`<div class="li" data-host=${host}>
      <div class="t"><span class="name">${host}</span></div>
      ${action}
    </div>`;
  }

  private renderRemove(host: string) {
    return html`<voltgate-button
      variant="danger"
      size="sm"
      @click=${() => void guardedOnce(this, () => this.drop(host))}
      >${t("shell.hosts.remove")}</voltgate-button
    >`;
  }

  private add(event: SubmitEvent): void {
    event.preventDefault();
    const form = event.target as HTMLFormElement;
    const host = hostFromInput(formText(new FormData(form), "host"));
    void guardedOnce(this, async () => {
      if (host === null) throw new Error(t("shell.hosts.invalid"));
      await this.save((hosts) => [...hosts, host]);
      form.reset();
    });
  }

  /** Unter der Domain geöffnet, die wegfällt: erst fragen, die Seite lädt danach hier nicht mehr */
  private async drop(host: string): Promise<void> {
    if (host === location.hostname && !(await this.confirmOwn(host))) return;
    await this.save((hosts) => hosts.filter((name) => name !== host));
  }

  private async confirmOwn(host: string): Promise<boolean> {
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog.ask({
      heading: t("shell.hosts.removeTitle", { host }),
      body: t("shell.hosts.removeBody"),
      confirm: t("shell.hosts.remove"),
      danger: true,
    });
  }

  /** Ändert die Liste auf dem gespeicherten Stand, nicht auf dem der offenen Seite */
  private async save(change: (hosts: string[]) => string[]): Promise<void> {
    const { allowedHosts } = await api<SecuritySettings>(PATH);
    const body = { allowedHosts: change(allowedHosts) };
    this.settings = await api<SecuritySettings>(PATH, { method: "PUT", body });
  }
}

customElements.define("voltgate-hosts-card", HostsCard);
