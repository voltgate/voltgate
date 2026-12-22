// Karte für den Slot `dashboard.card` (Test der View-Schnittstelle): Gruß aus den Settings und eine
// Leiste mit fester Pixelbreite, die wie die Diagramme der Tageskarten der Breite der Karte folgt
// (Test: Karten schrumpfen nach dem Ausklappen der Seitenleiste wieder auf ihre Zelle)
import type { ViewContext } from "@voltgate/sdk/view";
import { css, html, LitElement } from "lit";

export class HelloCard extends LitElement {
  static override properties = { ctx: { attribute: false }, width: { state: true } };
  static override styles = css`
    .bar {
      display: block;
    }
    svg {
      display: block;
    }
  `;
  declare ctx: ViewContext;
  declare width: number;
  private observer?: ResizeObserver;

  constructor() {
    super();
    this.width = 200;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.observer?.disconnect();
  }

  protected override firstUpdated(): void {
    const bar = this.renderRoot.querySelector(".bar");
    if (!bar || typeof ResizeObserver === "undefined") return;
    this.observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry?.contentRect.width ?? 0);
      if (width > 0 && width !== this.width) this.width = width;
    });
    this.observer.observe(bar);
  }

  override render() {
    const greeting = this.ctx.addon.settings.greeting;
    return html`<voltgate-card heading=${this.ctx.t("hello-worker.card.title")}>
      <p data-testid="hello-greeting">${typeof greeting === "string" ? greeting : ""}</p>
      <div class="bar">
        <svg width=${this.width} height="8" aria-hidden="true">
          <rect width="100%" height="8"></rect>
        </svg>
      </div>
    </voltgate-card>`;
  }
}

customElements.define("hello-worker-card", HelloCard);
