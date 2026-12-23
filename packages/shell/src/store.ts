// Zustand der Shell (Systeminfo, Sprache); Komponenten aktualisieren sich über StoreController
import type { SystemInfo } from "@voltgate/sdk/schema";
import { setUiTexts, type UiTexts } from "@voltgate/ui";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { api } from "./api.js";
import { I18n } from "./i18n.js";

/** Texte der Bausteine aus @voltgate/ui in der Sprache der Shell */
function uiTexts(): UiTexts {
  return {
    themeToggle: t("shell.theme.toggle"),
    back: t("shell.back"),
    close: t("shell.close"),
    decrease: t("shell.decrease"),
    increase: t("shell.increase"),
    maxPhase: t("shell.maxPhase"),
    phaseEstimated: t("shell.phaseEstimated"),
    phasesDerived: t("shell.phasesDerived"),
    readOnly: t("shell.readOnly"),
    today: t("shell.dayAxis.today"),
    tomorrow: t("shell.dayAxis.tomorrow"),
    oneDay: t("shell.dayAxis.oneDay"),
    twoDays: t("shell.dayAxis.twoDays"),
    period: t("shell.dayAxis.period"),
    favorite: t("shell.devices.favorite.label"),
  };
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
