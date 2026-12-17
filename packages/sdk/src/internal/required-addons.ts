// Pflicht-Addons: Übersicht und Verlauf sind feste Bestandteile von voltgate (Shell-Routen #/overview und
// #/history); der Core verhindert Deaktivieren und Entfernen
export const REQUIRED_ADDONS: readonly string[] = ["view-overview", "view-history"];

export function isRequiredAddon(id: string): boolean {
  return REQUIRED_ADDONS.includes(id);
}
