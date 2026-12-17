// Karte „Darstellung“: Sprache (Segment bis drei Sprachen, sonst Auswahlliste) und Farben
// (Automatisch, Hell, Dunkel); beides gilt für diesen Browser
import { css, html, LitElement, nothing } from "lit";
import { guarded } from "../../errors.js";
import { storeLocale } from "../../i18n.js";
import {
  loadLocales,
  localeName,
  setTheme,
  SHELL_LOCALES,
  themeSetting,
  THEMES,
  type Theme,
} from "../../preferences.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

/** Bis zu so vielen Sprachen ein Segment, darüber eine Auswahlliste */
const SEGMENT_MAX = 3;

export class AppearanceCard extends LitElement {
  static override properties = { locales: { state: true }, error: { state: true } };
  static override styles = [
    pageStyles,
    css`
      .field {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--voltgate-space-2);
      }
      .label {
        font-size: var(--voltgate-font-size-label);
        font-weight: var(--voltgate-font-weight-bold);
      }
    `,
  ];
  declare locales: string[];
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { locales: SHELL_LOCALES, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // Ohne Liste bleiben die Sprachen der Shell wählbar
    void guarded(this, async () => {
      this.locales = await loadLocales();
    });
  }

  override render() {
    const themes = THEMES.map((value) => ({ value, label: t(`shell.theme.${value}`) }));
    return html`<voltgate-card heading=${t("shell.theme.label")} data-testid="appearance">
      <div class="stack">
        <div class="field">
          <span class="label">${t("shell.language")}</span>${this.renderLocales()}
        </div>
        <div class="field">
          <span class="label">${t("shell.account.colors")}</span>
          <voltgate-mode-switch
            .options=${themes}
            value=${themeSetting()}
            label=${t("shell.account.colors")}
            @voltgate-change=${(e: CustomEvent<{ value: Theme }>) => this.onTheme(e.detail.value)}
          ></voltgate-mode-switch>
        </div>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      </div>
    </voltgate-card>`;
  }

  private renderLocales() {
    const current = store.i18n.locale;
    const onLocale = (locale: string) => void guarded(this, () => this.setLocale(locale));
    if (this.locales.length > SEGMENT_MAX)
      return html`<select
        aria-label=${t("shell.language")}
        @change=${(e: Event) => onLocale((e.target as HTMLSelectElement).value)}
      >
        ${this.locales.map((l) => html`<option value=${l} ?selected=${current === l}>${localeName(l)}</option>`)}
      </select>`;
    const options = this.locales.map((value) => ({ value, label: localeName(value) }));
    return html`<voltgate-mode-switch
      .options=${options}
      value=${current}
      label=${t("shell.language")}
      @voltgate-change=${(e: CustomEvent<{ value: string }>) => onLocale(e.detail.value)}
    ></voltgate-mode-switch>`;
  }

  private async setLocale(locale: string): Promise<void> {
    storeLocale(locale);
    await store.setLocale(locale);
  }

  private onTheme(theme: Theme): void {
    setTheme(theme);
    this.requestUpdate();
  }
}

customElements.define("voltgate-appearance-card", AppearanceCard);
