// Breite der Shell: ab 900 px Desktop (Seitenleiste, Panels), darunter mobil (Reiter, Sheets)
import type { ReactiveController, ReactiveControllerHost } from "lit";

const WIDE = "(min-width: 900px)";

/** Rendert den Host neu, wenn die Grenze von 900 px überschritten wird; ohne `matchMedia` Desktop */
export class WideController implements ReactiveController {
  private readonly media = window.matchMedia?.(WIDE);
  private readonly onChange = () => this.host.requestUpdate();

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  get wide(): boolean {
    return this.media?.matches ?? true;
  }

  hostConnected(): void {
    this.media?.addEventListener("change", this.onChange);
  }

  hostDisconnected(): void {
    this.media?.removeEventListener("change", this.onChange);
  }
}
