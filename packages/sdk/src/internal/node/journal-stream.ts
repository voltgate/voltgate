// Läuft die Ausgabe ins Journal? systemd setzt `JOURNAL_STREAM=<dev>:<ino>` für stdout/stderr eines
// Dienstes. Die Variable erbt jeder Kindprozess, darum zählt sie nur, wenn sie zu fd 1 oder 2 passt
// (sd_journal_stream_fd(3), systemd.exec(5)). Nur dann versteht journald das Präfix `<n>` (→ ADR-038).
import { fstatSync } from "node:fs";

/** `dev` und `ino` eines Dateideskriptors (wie `fstatSync(fd, { bigint: true })`) */
export type FdStat = (fd: number) => { dev: number | bigint; ino: number | bigint };

const STREAM = /^(\d+):(\d+)$/;

const bigintStat: FdStat = (fd) => fstatSync(fd, { bigint: true });

/** `true`, wenn stdout oder stderr der Stream aus `JOURNAL_STREAM` ist */
export function journalStreamOf(
  env: NodeJS.ProcessEnv = process.env,
  fstat: FdStat = bigintStat,
): boolean {
  const match = STREAM.exec(env.JOURNAL_STREAM ?? "");
  if (!match) return false;
  const expected = `${match[1]}:${match[2]}`;
  return [1, 2].some((fd) => streamOf(fd, fstat) === expected);
}

/** `<dev>:<ino>` eines Deskriptors; ein geschlossener Deskriptor passt nie */
function streamOf(fd: number, fstat: FdStat): string | null {
  try {
    const { dev, ino } = fstat(fd);
    return `${dev}:${ino}`;
  } catch {
    // Erwartet: fd geschlossen oder nicht prüfbar, dann kein Journal
    return null;
  }
}
