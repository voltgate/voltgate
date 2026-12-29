// Menge von Listenern mit Fehlergrenze je Aufruf, genutzt vom Core und vom Worker eines Addons

/** Fehlergrenze eines Aufrufs, auch für ein zurückgegebenes Promise */
export function guarded(run: () => unknown, onError: (err: unknown) => void): void {
  try {
    const result = run();
    if (result instanceof Promise) result.catch(onError);
  } catch (err) {
    onError(err);
  }
}

/** Ein fehlerhafter Listener hält weder die übrigen noch den Aufrufer auf */
export class Listeners<T = void> {
  private readonly listeners = new Set<(value: T) => void>();

  constructor(private readonly onError: (err: unknown) => void) {}

  /** Liefert die Abmeldung */
  add(listener: (value: T) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Über eine Kopie: Ein Listener darf sich im Aufruf abmelden */
  notify(value: T): void {
    for (const listener of [...this.listeners]) guarded(() => listener(value), this.onError);
  }
}
