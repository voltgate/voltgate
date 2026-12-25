// Zustand der Shell (Systeminfo, Sprache); Komponenten aktualisieren sich über StoreController
import type { SystemInfo } from "@voltgate/sdk/schema";
import { setUiTexts, type UiTexts } from "@voltgate/ui";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { api } from "./api.js";
import { I18n } from "./i18n.js";

/** Schlüssel der Shell je Text der Bausteine aus @voltgate/ui */
const UI_TEXT_KEYS: Record<keyof UiTexts, string> = {
  themeToggle: "shell.theme.toggle",
  back: "shell.back",
  close: "shell.close",
  decrease: "shell.decrease",
  increase: "shell.increase",
  maxPhase: "shell.maxPhase",
  phaseEstimated: "shell.phaseEstimated",
  phasesDerived: "shell.phasesDerived",
  readOnly: "shell.readOnly",
  today: "shell.dayAxis.today",
  tomorrow: "shell.dayAxis.tomorrow",
  oneDay: "shell.dayAxis.oneDay",
  twoDays: "shell.dayAxis.twoDays",
  period: "shell.dayAxis.period",
  favorite: "shell.devices.favorite.label",
  outlookChart: "shell.devices.outlook.chart",
  outlookNone: "shell.devices.outlook.none",
  outlookNoPrice: "shell.devices.outlook.noPrice",
  priceUnit: "shell.devices.outlook.priceUnit",
  outlookPv: "shell.devices.outlook.legend.pv",
  outlookPending: "shell.devices.outlook.pending",
};

/** Texte der Bausteine aus @voltgate/ui in der Sprache der Shell */
function uiTexts(): UiTexts {
  const entries = Object.entries(UI_TEXT_KEYS).map(([name, key]) => [name, t(key)]);
  return Object.fromEntries(entries) as UiTexts;
}

class ShellStore extends EventTarget {
  info: SystemInfo | undefined;
  readonly i18n = new I18n();

  /** Liest /system/info neu (nach Setup, Login, Logout) */
  async refresh(): Promise<void> {
    this.info = await api<SystemInfo>("/api/v1/system/info");
    this.changed();
  }

  async setLocale(locale: string): Promise<void> {
    await this.i18n.load(locale);
    // Texte der Bausteine aus @voltgate/ui (auch in Views) in derselben Sprache
    setUiTexts(uiTexts());
    this.changed();
  }

  /** Lädt die Texte neu, z. B. nach Installation oder Aktivierung eines Addons */
  async reloadTexts(): Promise<void> {
    await this.setLocale(this.i18n.locale);
  }

  changed(): void {
    this.dispatchEvent(new Event("change"));
  }
}

export const store = new ShellStore();

/** Kürzel für Texte in Templates */
export const t = (key: string, params?: Record<string, string | number>) =>
  store.i18n.t(key, params);

/** Rendert den Host neu, wenn sich der Zustand ändert */
export class StoreController implements ReactiveController {
  private readonly onChange = () => this.host.requestUpdate();

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  hostConnected(): void {
    store.addEventListener("change", this.onChange);
  }

  hostDisconnected(): void {
    store.removeEventListener("change", this.onChange);
  }
}
