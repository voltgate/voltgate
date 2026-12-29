// Kurze Rückmeldung als Popup unten in der Mitte (mobil über den Reitern), z. B. nach „Nach Updates suchen“
// ohne Ergebnis. `showToast` geht über ein Ereignis an das eine `voltgate-toast-host` im Rahmen der Shell;
// eine neue Meldung ersetzt die vorige. Sie verschwindet nach einigen Sekunden oder über „Schließen“.
// Screenreader lesen sie über die Live-Region vor (ohne Rolle `status`, die Seiten für Formular-Ergebnisse
// nutzen).
import { css, html, LitElement, nothing } from "lit";
import { navOffset } from "./shell/nav-offset.js";
import { t } from "./store.js";

export type ToastVariant = "success" | "warning";

export interface Toast {
  text: string;
  variant: ToastVariant;
}

const TOAST_EVENT = "voltgate-toast";
/** Anzeigedauer; lang genug zum Lesen eines Satzes */
export const TOAST_MS = 5000;

export function showToast(text: string, variant: ToastVariant = "success"): void {
  window.dispatchEvent(new CustomEvent<Toast>(TOAST_EVENT, { detail: { text, variant } }));
}

export class ToastHost extends LitElement {
  static override properties = { toast: { state: true } };
  static override styles = css`
    :host {
      position: fixed;
      inset-inline: 0;
      bottom: var(--voltgate-space-4);
      z-index: 20;
      display: flex;
      justify-content: center;
      padding-inline: var(--voltgate-space-3);
      pointer-events: none;
    }
    .toast {
      display: flex;
      align-items: center;
      gap: var(--voltgate-space-2-5);
      max-width: 480px;
      padding: var(--voltgate-space-2-5) var(--voltgate-space-2) var(--voltgate-space-2-5)
        var(--voltgate-layout-gap);
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      font-size: var(--voltgate-font-size-control);
      /* Schatten aus dem Text-Token (ADR-031: keine festen Farben); dunkel ein heller Saum */
      box-shadow: 0 6px 24px color-mix(in srgb, var(--voltgate-color-text) 18%, transparent);
      pointer-events: auto;
    }
    .success voltgate-icon {
      color: var(--voltgate-color-success);
    }
    .warning voltgate-icon {
      color: var(--voltgate-color-warning);
    }
    .text {
      flex: 1;
    }
    button {
      display: inline-flex;
      padding: var(--voltgate-space-1);
      border: 0;
      border-radius: var(--voltgate-radius-sm);
      background: none;
      color: var(--voltgate-color-muted);
      cursor: pointer;
    }
    button:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
    }
    @media (max-width: 899px) {
      :host {
        bottom: calc(76px + ${navOffset});
      }
    }
  `;
  declare toast: Toast | null;
  private timer: number | undefined;
  private readonly onToast = (event: Event) => this.show((event as CustomEvent<Toast>).detail);

  constructor() {
    super();
    this.toast = null;
  }

  override connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener(TOAST_EVENT, this.onToast);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener(TOAST_EVENT, this.onToast);
    window.clearTimeout(this.timer);
  }

  override render() {
    return html`<div aria-live="polite" aria-atomic="true">
      ${this.toast ? this.renderToast(this.toast) : nothing}
    </div>`;
  }

  private renderToast(toast: Toast) {
    const icon = toast.variant === "success" ? "check" : "alert";
    return html`<div class="toast ${toast.variant}" data-testid="toast">
      <voltgate-icon name=${icon} size="18"></voltgate-icon>
      <span class="text">${toast.text}</span>
      <button aria-label=${t("shell.close")} @click=${this.hide}>
        <voltgate-icon name="x" size="16"></voltgate-icon>
      </button>
    </div>`;
  }

  private show(toast: Toast): void {
    this.toast = toast;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(this.hide, TOAST_MS);
  }

  private readonly hide = (): void => {
    window.clearTimeout(this.timer);
    this.toast = null;
  };
}

customElements.define("voltgate-toast-host", ToastHost);
