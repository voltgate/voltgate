// Kennzeichen eines Addon-Workers: der Core setzt es als `workerData`, die Laufzeit prüft es
export const ADDON_WORKER_DATA = { voltgateAddon: true } as const;

/** true nur im Worker-Thread, den der Core für ein Addon startet (nicht in Test-Runnern) */
export function isAddonWorkerData(data: unknown): boolean {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as Record<string, unknown>).voltgateAddon === true
  );
}
