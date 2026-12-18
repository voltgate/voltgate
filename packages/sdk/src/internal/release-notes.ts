// Release-Hinweise aus RELEASES.md: Abschnitt einer Version und ihr Datum (Core-Paket, Addons, Katalog)

/** Zeilen von `## <version> (…)` bis vor die nächste Überschrift `## `; `-1`, wenn er fehlt */
function sectionStart(lines: readonly string[], version: string): number {
  return lines.findIndex((line) => line.startsWith(`## ${version} `) || line === `## ${version}`);
}

/** Abschnitt `## <version> (…)` aus RELEASES.md bis zum nächsten `## `; ohne Abschnitt leer */
export function releaseNotes(markdown: string, version: string): string {
  const lines = markdown.split("\n");
  const start = sectionStart(lines, version);
  if (start < 0) return "";
  const end = lines.findIndex((line, i) => i > start && line.startsWith("## "));
  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .join("\n")
    .trim();
}

/**
 * Datum in Klammern der Überschrift als `YYYY-MM-DD`: `## 1.1.0 (2026-12-18)` (Addons) bzw.
 * `## 0.9.0 (18.12.2026)` (Core); sonst `null`
 */
export function releaseDate(markdown: string, version: string): string | null {
  const lines = markdown.split("\n");
  const heading = lines[sectionStart(lines, version)];
  const inBrackets = heading ? /\(([^)]+)\)/.exec(heading)?.[1]?.trim() : undefined;
  if (!inBrackets) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(inBrackets);
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(inBrackets);
  const parts = iso ? [iso[1], iso[2], iso[3]] : german ? [german[3], german[2], german[1]] : null;
  return parts ? validDate(Number(parts[0]), Number(parts[1]), Number(parts[2])) : null;
}

/** `YYYY-MM-DD`, wenn es den Tag gibt (kein 31.02.) */
function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  const same =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  if (!same) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}
