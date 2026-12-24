// Gemeinsamer Entwurf aller Strategien eines Geräts (Karte „Strategien“): je Strategie
// (`<addon>/<id>`) der gespeicherte Stand des Servers und der Entwurf. Unveränderlich; jede
// Änderung liefert einen neuen Entwurf. Rein, ohne DOM und API.
import type {
  OutlookPreviewBody,
  SettingValues,
  StrategyTarget,
  StrategyTargetBody,
} from "@voltgate/sdk/schema";

interface Entry {
  saved: StrategyTargetBody;
  current: StrategyTargetBody;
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
      return [targetKey(target), { saved: body, current: body }] as const;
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
      .filter(([, entry]) => !sameBody(entry.saved, entry.current))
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
    const body = bodyOf(target);
    return this.with(key, { saved: body, current: body });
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

/** Gleicher Inhalt; leere Werte (`null`) zählen wie fehlende, die Reihenfolge der Felder nicht */
function sameBody(a: StrategyTargetBody, b: StrategyTargetBody): boolean {
  return a.enabled === b.enabled && canonical(a.config) === canonical(b.config);
}

function canonical(config: SettingValues): string {
  const entries = Object.entries(config)
    .filter(([, value]) => value !== null && value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(entries);
}
