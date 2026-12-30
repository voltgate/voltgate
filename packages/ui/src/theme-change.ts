// Meldet den Wechsel zwischen Hell und Dunkel, für Elemente, die Token-Farben selbst auslesen (Canvas).
// CSS folgt den Tokens von allein. Zwei Auslöser wie in `tokens.css`: das System
// (`prefers-color-scheme`) und die Wahl des Nutzers (`data-theme` an `<html>`).
import type { ReactiveController, ReactiveControllerHost } from "lit";

const DARK = "(prefers-color-scheme: dark)";

export class ThemeChangeController implements ReactiveController {
  private readonly system = window.matchMedia(DARK);
  private readonly chosen: MutationObserver;

  constructor(
    host: ReactiveControllerHost,
    private readonly onChange: () => void,
  ) {
    this.chosen = new MutationObserver(onChange);
    host.addController(this);
  }

  hostConnected(): void {
    this.system.addEventListener("change", this.onChange);
    this.chosen.observe(document.documentElement, { attributeFilter: ["data-theme"] });
  }

  hostDisconnected(): void {
    this.system.removeEventListener("change", this.onChange);
    this.chosen.disconnect();
  }
}
