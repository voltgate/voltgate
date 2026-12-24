// Gemeinsamer Entwurf aller Strategien eines Geräts (Karte „Strategien“): je Strategie
// (`<addon>/<id>`) der gespeicherte Stand des Servers und der Entwurf. Unveränderlich; jede
// Änderung liefert einen neuen Entwurf. Verglichen wird mit den Standardwerten des Schemas: Das
// Formular liefert alle Felder, der Server nur gesetzte. Rein, ohne DOM und API.
import { defaultsOf } from "@voltgate/sdk/internal";
import type {
  OutlookPreviewBody,
  SettingValues,
  StrategyTarget,
  StrategyTargetBody,
} from "@voltgate/sdk/schema";

interface Entry {
  saved: StrategyTargetBody;
  current: StrategyTargetBody;
  /** Standardwerte des Schemas; ein fehlendes Feld zählt wie sein Standard */
  defaults: SettingValues;
}

/** Schlüssel einer Strategie wie im Ausblick */
export function targetKey(target: Pick<StrategyTarget, "addon" | "strategy">): string {
  return `${target.addon}/${target.strategy}`;
}

/** Entwurf aller Strategien eines Geräts; gespeichert = Stand des Servers */
export class StrategyDraft {
  private constructor(private readonly entries: ReadonlyMap<string, Entry>) {}

  static from(targets: readonly StrategyTarget[]): StrategyDraft {
    const entries = targets.map((target) => {
      const body = bodyOf(target);
      const defaults = defaultsOf(target.schema);
      return [targetKey(target), { saved: body, current: body, defaults }] as const;
    });
    return new StrategyDraft(new Map(entries));
  }

  /** Stand des Entwurfs einer Strategie */
  get(key: string): StrategyTargetBody | undefined {
    return this.entries.get(key)?.current;
  }

  /** Neuer Entwurf mit geänderten Feldern einer Strategie; unbekannte Schlüssel ändern nichts */
  set(key: string, patch: Partial<StrategyTargetBody>): StrategyDraft {
    const entry = this.entries.get(key);
    if (!entry) return this;
    const current = { ...entry.current, ...patch };
    return this.with(key, { ...entry, current });
  }

  /** Schlüssel, deren Entwurf vom gespeicherten Stand abweicht, in der Reihenfolge von `from` */
  changed(): string[] {
    return [...this.entries]
      .filter(([, entry]) => !sameBody(entry.saved, entry.current, entry.defaults))
      .map(([key]) => key);
  }

  /** Body der Vorschau: nur geänderte Strategien */
  previewBody(): OutlookPreviewBody {
    const targets: Record<string, StrategyTargetBody> = {};
    for (const key of this.changed()) targets[key] = this.entries.get(key)!.current;
    return { targets };
  }

  /** Nach dem Speichern: Stand des Servers ist gespeichert und Entwurf zugleich */
  markSaved(key: string, target: StrategyTarget): StrategyDraft {
    const entry = this.entries.get(key);
    if (!entry) return this;
    const body = bodyOf(target);
    return this.with(key, { ...entry, saved: body, current: body });
  }

  /** Alle Änderungen verwerfen */
  discard(): StrategyDraft {
    const entries = [...this.entries].map(
      ([key, entry]) => [key, { ...entry, current: entry.saved }] as const,
    );
    return new StrategyDraft(new Map(entries));
  }

  private with(key: string, entry: Entry): StrategyDraft {
    return new StrategyDraft(new Map([...this.entries, [key, entry]]));
  }
}

function bodyOf(target: StrategyTarget): StrategyTargetBody {
  return { enabled: target.enabled, config: target.config };
}

/**
 * Gleicher Inhalt; leere Werte (`null`) zählen wie fehlende, fehlende wie ihr Standard, die
 * Reihenfolge der Felder nicht
 */
function sameBody(a: StrategyTargetBody, b: StrategyTargetBody, defaults: SettingValues): boolean {
  return a.enabled === b.enabled && canonical(a.config, defaults) === canonical(b.config, defaults);
}

function canonical(config: SettingValues, defaults: SettingValues): string {
  const set = Object.entries(config).filter(([, value]) => value !== null && value !== undefined);
  const entries = Object.entries({ ...defaults, ...Object.fromEntries(set) }).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return JSON.stringify(entries);
}
