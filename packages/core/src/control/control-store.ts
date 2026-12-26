// Gespeicherte Einstellungen der Regelung in der Tabelle `settings`: global, pro Verbraucher
// (Modus und Regelparameter) und die Prioritätsliste
import {
  checkSettingValues,
  HttpError,
  resolveSettings,
  type SettingsCheck,
} from "@voltgate/sdk/internal";
import {
  CONSUMER_SETTINGS_SCHEMA,
  CONTROL_SETTINGS_SCHEMA,
  type ConsumerMode,
  type ControlSettings,
  type ManualOverride,
  type SettingsSchema,
  type SettingValues,
} from "@voltgate/sdk/schema";
import type { SettingsRepo } from "../db/settings-repo.js";

const SETTINGS_KEY = "control.settings";
const CONSUMERS_KEY = "control.consumers";
const ORDER_KEY = "control.order";
const SHADOW_KEY = "control.shadowSince";
const SHADOW_ENDED_KEY = "control.shadowEnded";
const REVERTS_KEY = "control.manualReverts";
const TIMES_KEY = "control.consumerTimes";

/** Zustand und Zeitpunkte der letzten Wechsel eines Verbrauchers [ms]; übersteht einen Neustart */
export interface ConsumerTimes {
  on: boolean;
  since: number | null;
  lastOff: number | null;
  lastPhaseSwitch: number | null;
  /** Letzte Abschaltung an einer Stromkreisgrenze; fehlt in Einträgen bis 0.25 */
  limitOffAt?: number | null;
}

/** Standardmodus eines neuen Verbrauchers */
export const DEFAULT_MODE: ConsumerMode = "smart";

interface StoredConsumer {
  mode?: ConsumerMode;
  settings?: SettingValues;
  /** Handschaltung am Gerät; übersteht einen Neustart */
  manual?: ManualOverride | null;
}

export class ControlStore {
  constructor(private readonly repo: SettingsRepo) {}

  settings(): ControlSettings {
    return resolveSettings(
      CONTROL_SETTINGS_SCHEMA,
      this.repo.get(SETTINGS_KEY, {}),
    ) as unknown as ControlSettings;
  }

  /** Prüft wie bei Addon-Settings; 422 `settings-invalid` mit Fehlern pro Feld */
  saveSettings(input: unknown): ControlSettings {
    const stored = this.repo.get<SettingValues>(SETTINGS_KEY, {});
    const check = validated(CONTROL_SETTINGS_SCHEMA, input, stored);
    this.repo.set(SETTINGS_KEY, check.values);
    return this.settings();
  }

  /** Beginn des laufenden Schattenbetriebs [ms] */
  shadowSince(): number | null {
    return this.repo.get<number | null>(SHADOW_KEY, null);
  }

  setShadowSince(ts: number | null): void {
    if (ts === null) this.repo.delete(SHADOW_KEY);
    else this.repo.set(SHADOW_KEY, ts);
  }

  /** Ende des letzten Schattenbetriebs [ms], solange keiner läuft */
  shadowEnded(): number | null {
    return this.repo.get<number | null>(SHADOW_ENDED_KEY, null);
  }

  setShadowEnded(ts: number | null): void {
    if (ts === null) this.repo.delete(SHADOW_ENDED_KEY);
    else this.repo.set(SHADOW_ENDED_KEY, ts);
  }

  mode(id: string): ConsumerMode {
    return this.consumers()[id]?.mode ?? DEFAULT_MODE;
  }

  /** Ein gesetzter Modus beendet eine Handschaltung */
  setMode(id: string, mode: ConsumerMode): void {
    this.updateConsumer(id, { mode, manual: null });
  }

  manual(id: string): ManualOverride | null {
    return this.consumers()[id]?.manual ?? null;
  }

  setManual(id: string, manual: ManualOverride | null): void {
    this.updateConsumer(id, { manual });
  }

  /** Zeit der letzten Rückschaltung („ignorieren“) je Verbraucher; übersteht einen Neustart */
  revertTimes(): Map<string, number> {
    return new Map(Object.entries(this.repo.get<Record<string, number>>(REVERTS_KEY, {})));
  }

  /** Speichert die Zeit; Einträge von Verbrauchern außerhalb von `known` entfallen */
  setRevertTime(id: string, ts: number, known: readonly string[]): void {
    const times = Object.fromEntries(
      [...this.revertTimes()].filter(([each]) => each !== id && known.includes(each)),
    );
    this.repo.set(REVERTS_KEY, { ...times, [id]: ts });
  }

  /** Gespeicherte Schutzzeiten je Verbraucher (Mindestlaufzeit, Sperrzeit, Phasenwechsel) */
  consumerTimes(): Map<string, ConsumerTimes> {
    return new Map(Object.entries(this.repo.get<Record<string, ConsumerTimes>>(TIMES_KEY, {})));
  }

  /** Ersetzt alle Einträge; Verbraucher außerhalb von `known` entfallen */
  setConsumerTimes(times: ReadonlyMap<string, ConsumerTimes>, known: readonly string[]): void {
    const kept = [...times].filter(([id]) => known.includes(id));
    this.repo.set(TIMES_KEY, Object.fromEntries(kept));
  }

  /** Regelparameter mit Defaults */
  consumerSettings(id: string): SettingValues {
    return resolveSettings(CONSUMER_SETTINGS_SCHEMA, this.consumers()[id]?.settings ?? {});
  }

  /** Ersetzt die Parameter (nicht gesetzte Felder fallen auf den Default zurück) */
  saveConsumerSettings(id: string, input: unknown): SettingValues {
    const check = validated(CONSUMER_SETTINGS_SCHEMA, input);
    this.updateConsumer(id, { settings: check.values });
    return this.consumerSettings(id);
  }

  order(): string[] {
    return this.repo.get<string[]>(ORDER_KEY, []);
  }

  setOrder(order: readonly string[]): void {
    this.repo.set(ORDER_KEY, order);
  }

  /**
   * Modus, Parameter, Handschaltung, Rückschaltung, Schutzzeiten und Priorität entfernter
   * Verbraucher löschen
   */
  forget(ids: readonly string[]): void {
    this.forgetIn(CONSUMERS_KEY, ids);
    this.forgetIn(REVERTS_KEY, ids);
    this.forgetIn(TIMES_KEY, ids);
    const order = this.order();
    const rest = order.filter((id) => !ids.includes(id));
    if (rest.length !== order.length) this.setOrder(rest);
  }

  /** Einträge der `ids` aus einem Objekt in `settings` entfernen (nur bei Änderung schreiben) */
  private forgetIn(key: string, ids: readonly string[]): void {
    const all = this.repo.get<Record<string, unknown>>(key, {});
    const kept = Object.entries(all).filter(([id]) => !ids.includes(id));
    if (kept.length !== Object.keys(all).length) this.repo.set(key, Object.fromEntries(kept));
  }

  private consumers(): Record<string, StoredConsumer> {
    return this.repo.get<Record<string, StoredConsumer>>(CONSUMERS_KEY, {});
  }

  private updateConsumer(id: string, change: StoredConsumer): void {
    const all = this.consumers();
    this.repo.set(CONSUMERS_KEY, { ...all, [id]: { ...all[id], ...change } });
  }
}

function validated(schema: SettingsSchema, input: unknown, stored?: SettingValues): SettingsCheck {
  const check = checkSettingValues(schema, input, stored);
  const keys = Object.keys(check.errors);
  if (keys.length > 0) {
    throw new HttpError(422, "settings-invalid", `Invalid settings: ${keys.join(", ")}`, {
      fields: check.errors,
    });
  }
  return check;
}
