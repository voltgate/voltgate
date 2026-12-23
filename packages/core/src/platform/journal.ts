// Download des Journals (→ ADR-038): `journalctl` mit festen Argumenten für die Units `voltgate` und
// `voltgate-update`, gzip als Stream. Nur verfügbar, wenn der Core selbst ins Journal schreibt
// (`journalStreamOf`); Lesen erlaubt die Gruppe `systemd-journal` aus `voltgate.service`.
import type { Clock, Logger } from "@voltgate/sdk";
import { errorMessage, HttpError } from "@voltgate/sdk/internal";
import type { JournalRange } from "@voltgate/sdk/schema";
import { type ChildProcess, spawn } from "node:child_process";
import type { Readable } from "node:stream";
import { createGzip, type Gzip } from "node:zlib";
import { dayOf, startOfDay } from "../history/time.js";

export type JournalSpawn = (command: string, args: readonly string[]) => ChildProcess;

export interface JournalExportOptions {
  /** stdout bzw. stderr des Core gehen ins Journal */
  available: boolean;
  clock: Clock;
  logger: Logger;
  spawn?: JournalSpawn;
}

const HOUR_MS = 3_600_000;
const STDERR_LIMIT = 500;

/** Erste Ausgabe von journalctl; `done`: der Prozess endete ohne Ausgabe mit Code 0 */
interface FirstOutput {
  chunk: Buffer | null;
  done: boolean;
}

/** Beginn des Bereichs: `today` ab Mitternacht in der Zeitzone der Anlage */
export function sinceOf(range: JournalRange, now: number, timezone: string): number {
  if (range === "today") return startOfDay(dayOf(now, timezone), timezone);
  return now - (range === "24h" ? 24 : 7 * 24) * HOUR_MS;
}

/** Feste Argumente; aus der Anfrage kommt nur der geprüfte Bereich als Zahl */
export function journalArgs(since: number): string[] {
  const seconds = Math.floor(since / 1000);
  const units = ["-u", "voltgate", "-u", "voltgate-update"];
  return [...units, `--since=@${seconds}`, "-o", "short-iso", "--no-pager", "--quiet"];
}

const defaultSpawn: JournalSpawn = (command, args) =>
  spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });

const unavailable = () => new HttpError(503, "journal-unavailable", "Journal not available");

export class JournalExport {
  constructor(private readonly opts: JournalExportOptions) {}

  get available(): boolean {
    return this.opts.available;
  }

  /** gzip-Stream ab der ersten Ausgabe; ohne Journal bzw. bei einem Fehler davor 503 */
  async open(range: JournalRange, timezone: string): Promise<Readable> {
    if (!this.opts.available) throw unavailable();
    const since = sinceOf(range, this.opts.clock.now(), timezone);
    const child = (this.opts.spawn ?? defaultSpawn)("journalctl", journalArgs(since));
    try {
      return this.compress(child, await firstOutput(child));
    } catch (err) {
      this.opts.logger.warn("journal export failed", { error: errorMessage(err) });
      throw unavailable();
    }
  }

  private compress(child: ChildProcess, first: FirstOutput): Gzip {
    const gzip = createGzip();
    if (first.chunk) gzip.write(first.chunk);
    if (first.done) return (gzip.end(), gzip);
    child.stdout?.pipe(gzip, { end: false });
    child.on("error", (err) => this.finish(gzip, err));
    child.once("close", (code) => this.finish(gzip, code === 0 ? null : exitError(code, "")));
    // Bricht der Client ab, zerstört Fastify den Stream: journalctl beenden
    gzip.once("close", () => void (child.exitCode === null && child.kill()));
    return gzip;
  }

  /** Ende von journalctl: Stream schließen bzw. mit Fehler beenden; nach Abbruch nichts mehr */
  private finish(gzip: Gzip, error: Error | null): void {
    if (gzip.destroyed || gzip.writableEnded) return;
    if (!error) return void gzip.end();
    this.opts.logger.warn("journal export failed", { error: error.message });
    gzip.destroy(error);
  }
}

/** Wartet auf die erste Ausgabe bzw. das Ende; Fehler mit Code und Anfang von stderr */
function firstOutput(child: ChildProcess): Promise<FirstOutput> {
  const stderr = collect(child.stderr);
  return new Promise((resolve, reject) => {
    const onData = (chunk: Buffer) => {
      child.stdout?.pause();
      child.stdout?.off("data", onData);
      resolve({ chunk, done: false });
    };
    child.stdout?.on("data", onData);
    child.once("error", reject);
    child.once("close", (code: number | null) => {
      if (code === 0) resolve({ chunk: null, done: true });
      else reject(exitError(code, stderr()));
    });
  });
}

function exitError(code: number | null, stderr: string): Error {
  return new Error(`journalctl exited with ${code ?? "signal"}${stderr ? `: ${stderr}` : ""}`);
}

/** Die ersten Zeichen eines Streams */
function collect(stream: Readable | null): () => string {
  let text = "";
  stream?.on("data", (chunk: Buffer) => {
    if (text.length < STDERR_LIMIT) text = (text + chunk.toString()).slice(0, STDERR_LIMIT);
  });
  return () => text.trim();
}
