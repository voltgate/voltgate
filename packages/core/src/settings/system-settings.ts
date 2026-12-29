// Allgemeine Systemeinstellungen (Zeitzone, Standort, Historie) in der Tabelle `settings`. Die
// Zeitzone bestimmt die Tagesgrenzen von Historie und Sitzungen; ohne Wert gilt die des Systems.
import {
  checkSettingValues,
  HttpError,
  type Listeners,
  resolveSettings,
} from "@voltgate/sdk/internal";
import {
  SYSTEM_SETTINGS_SCHEMA,
  type SettingValues,
  type SystemSettings,
} from "@voltgate/sdk/schema";
import type { SettingsRepo } from "../db/settings-repo.js";
import { isValidTimezone, systemTimezone } from "../history/time.js";
import { listenersOf } from "../listeners.js";
import type { CoreLogger } from "../logger.js";

export const SYSTEM_SETTINGS_KEY = "system.settings";

export class SystemSettingsService {
  private readonly listeners: Listeners<SystemSettings>;

  constructor(
    private readonly repo: SettingsRepo,
    logger: CoreLogger,
    private readonly fallbackTimezone = systemTimezone(),
  ) {
    this.listeners = listenersOf(logger, "system settings");
  }

  get(): SystemSettings {
    const values = resolveSettings(SYSTEM_SETTINGS_SCHEMA, this.stored());
    const timezone = typeof values.timezone === "string" ? values.timezone : "";
    return {
      ...(values as unknown as SystemSettings),
      timezone: isValidTimezone(timezone) && timezone !== "" ? timezone : this.fallbackTimezone,
    };
  }

  timezone(): string {
    return this.get().timezone;
  }

  /** Prüft wie die Regel-Settings (422 `settings-invalid` mit Fehlern pro Feld) */
  save(input: unknown): SystemSettings {
    const check = checkSettingValues(SYSTEM_SETTINGS_SCHEMA, input, this.stored());
    const timezone = check.values.timezone;
    if (typeof timezone === "string" && !isValidTimezone(timezone)) {
      check.errors.timezone = { code: "option" };
    }
    const keys = Object.keys(check.errors);
    if (keys.length > 0) {
      throw new HttpError(422, "settings-invalid", `Invalid settings: ${keys.join(", ")}`, {
        fields: check.errors,
      });
    }
    this.repo.set(SYSTEM_SETTINGS_KEY, check.values);
    const saved = this.get();
    this.listeners.notify(saved);
    return saved;
  }

  onChange(listener: (settings: SystemSettings) => void): () => void {
    return this.listeners.add(listener);
  }

  private stored(): SettingValues {
    return this.repo.get<SettingValues>(SYSTEM_SETTINGS_KEY, {});
  }
}
