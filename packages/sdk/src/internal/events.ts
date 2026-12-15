// Abonnements von Ereignissen: Name, `<präfix>.*` oder `*`

/** Prüft `name` gegen ein Abonnement-Muster */
export function eventMatches(pattern: string, name: string): boolean {
  if (pattern === "*") return true;
  if (pattern.endsWith(".*")) return name.startsWith(pattern.slice(0, -1));
  return pattern === name;
}
