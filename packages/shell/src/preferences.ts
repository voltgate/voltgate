// Sprache (alle Sprachen mit Texten im Core, auch aus Sprachpaketen) und Darstellung
// (hell, dunkel, automatisch) pro Browser
import type { LocaleList } from "@voltgate/sdk/schema";
import { html, LitElement } from "lit";
import { api } from "./api.js";
import { errorText } from "./errors.js";
import { storeLocale } from "./i18n.js";
import { store, StoreController, t } from "./store.js";
import { pageStyles } from "./styles.js";

const THEME_KEY = "voltgate.theme";
const THEMES = ["auto", "light", "dark"] as const;
/** Mindestens die Sprachen der Shell, auch bevor die Liste geladen ist */
const SHELL_LOCALES = ["de", "en"];

/** Name einer Sprache in ihr selbst, z. B. `fr` → „français“ */
export function localeName(locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(locale) ?? locale;
  } catch {
    // Unbekannter Sprachcode: Code anzeigen
    return locale;
  }
}

/** Setzt `data-theme` an `<html>`; `auto` folgt dem System */
export function applyTheme(theme = localStorage.getItem(THEME_KEY) ?? "auto"): void {
  if (theme === "auto") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  // Views erfahren es über `ctx.onEnvChange`
  window.dispatchEvent(new Event("voltgate-theme"));
}

export class PreferencesCard extends LitElement {
  static override properties = { error: { state: true }, locales: { state: true } };
  static override styles = pageStyles;
  declare error: string;
  declare locales: string[];

  constructor() {
    super();
    new StoreController(this);
    this.error = "";
    this.locales = SHELL_LOCALES;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.loadLocales();
  }

  /** Fehlergrenze: Meldung auf der Karte, die Shell-Sprachen bleiben wählbar */
  private async loadLocales(): Promise<void> {
    try {
      const { locales } = await api<LocaleList>("/api/v1/i18n");
      this.locales = [...new Set([...SHELL_LOCALES, ...locales])].sort();
    } catch (err) {
      this.error = errorText(err);
    }
  }

  override render() {
    const theme = localStorage.getItem(THEME_KEY) ?? "auto";
    return html`<voltgate-card heading=${t("shell.theme.label")}>
      <form @submit=${(e: Event) => e.preventDefault()}>
        <label
          >${t("shell.language")}
          <select name="locale" @change=${this.onLocale}>
            ${this.locales.map((l) => html`<option value=${l} ?selected=${store.i18n.locale === l}>${localeName(l)}</option>`)}
          </select>
        </label>
        <label
          >${t("shell.theme.label")}
          <select name="theme" @change=${this.onTheme}>
            ${THEMES.map((id) => html`<option value=${id} ?selected=${theme === id}>${t(`shell.theme.${id}`)}</option>`)}
          </select>
        </label>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ""}
      </form>
    </voltgate-card>`;
  }

  private async onLocale(event: Event): Promise<void> {
    const locale = (event.target as HTMLSelectElement).value;
    storeLocale(locale);
    try {
      await store.setLocale(locale);
    } catch (err) {
      this.error = errorText(err);
    }
  }

  private onTheme(event: Event): void {
    const theme = (event.target as HTMLSelectElement).value;
    localStorage.setItem(THEME_KEY, theme);
    applyTheme(theme);
    this.requestUpdate();
  }
}

customElements.define("voltgate-preferences", PreferencesCard);
