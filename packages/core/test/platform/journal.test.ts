import { createTestLogger, FakeClock } from "@voltgate/sdk/testing";
import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough, type Readable } from "node:stream";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { JournalExport, journalArgs, sinceOf } from "../../src/platform/journal.js";

/** Nachgebauter Prozess von journalctl */
class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  exitCode: number | null = null;
  killed = false;

  kill(): boolean {
    this.killed = true;
    this.exit(null);
    return true;
  }

  /** Ende wie bei Node: erst die Streams, dann `exit` und `close` */
  exit(code: number | null): void {
    this.stdout.end();
    this.stderr.end();
    this.exitCode = code;
    setImmediate(() => (this.emit("exit", code), this.emit("close", code)));
  }
}

const NOW = Date.parse("2026-12-23T10:30:00Z");

function setup(available = true) {
  const { logger, lines } = createTestLogger();
  const children: FakeChild[] = [];
  const calls: [string, readonly string[]][] = [];
  const spawn = (command: string, args: readonly string[]) => {
    calls.push([command, args]);
    const child = new FakeChild();
    children.push(child);
    return child as unknown as ChildProcess;
  };
  const journal = new JournalExport({ available, clock: new FakeClock(NOW), logger, spawn });
  const child = () => children[0];
  return { journal, lines, calls, child };
}

async function gunzipped(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return gunzipSync(Buffer.concat(chunks)).toString();
}

describe("sinceOf und journalArgs", () => {
  it("heute ab Mitternacht in der Zeitzone, sonst 24 h bzw. 7 Tage zurück", () => {
    expect(sinceOf("today", NOW, "Europe/Berlin")).toBe(Date.parse("2026-12-22T23:00:00Z"));
    expect(sinceOf("today", NOW, "America/New_York")).toBe(Date.parse("2026-12-23T05:00:00Z"));
    expect(sinceOf("24h", NOW, "Europe/Berlin")).toBe(NOW - 86_400_000);
    expect(sinceOf("7d", NOW, "Europe/Berlin")).toBe(NOW - 7 * 86_400_000);
  });

  it("feste Argumente, Beginn in Sekunden", () => {
    expect(journalArgs(1_766_000_000_999)).toEqual([
      ...["-u", "voltgate", "-u", "voltgate-update", "--since=@1766000000"],
      ...["-o", "short-iso", "--no-pager", "--quiet"],
    ]);
  });
});

describe("JournalExport", () => {
  it("startet journalctl mit dem Bereich und liefert die Ausgabe als gzip", async () => {
    const { journal, calls, child } = setup();
    const opening = journal.open("today", "Europe/Berlin");
    child().stdout.write("Dez 23 voltgate[1]: level=info msg=a\n");
    const stream = await opening;
    child().stdout.write("Dez 23 voltgate[1]: level=debug msg=b\n");
    child().exit(0);
    expect(await gunzipped(stream)).toBe(
      "Dez 23 voltgate[1]: level=info msg=a\nDez 23 voltgate[1]: level=debug msg=b\n",
    );
    const since = Date.parse("2026-12-22T23:00:00Z") / 1000;
    expect(calls).toEqual([["journalctl", journalArgs(since * 1000)]]);
  });

  it("ohne Ausgabe mit Code 0: leere Datei", async () => {
    const { journal, child } = setup();
    const opening = journal.open("24h", "UTC");
    child().exit(0);
    expect(await gunzipped(await opening)).toBe("");
  });

  it("Code ≠ 0 ohne Ausgabe: 503 und Warnung mit Code und stderr", async () => {
    const { journal, lines, child } = setup();
    const opening = journal.open("7d", "UTC");
    child().stderr.write("No journal files were opened due to insufficient permissions.\n");
    child().exit(1);
    await expect(opening).rejects.toMatchObject({ status: 503, code: "journal-unavailable" });
    expect(lines).toEqual([expect.stringMatching(/^level=warn msg="journal export failed"/)]);
    expect(lines[0]).toContain("exited with 1: No journal files were opened");
  });

  it("Spawn-Fehler (journalctl fehlt): 503 und Warnung", async () => {
    const { journal, lines, child } = setup();
    const opening = journal.open("today", "UTC");
    child().emit("error", new Error("spawn journalctl ENOENT"));
    await expect(opening).rejects.toMatchObject({ status: 503, code: "journal-unavailable" });
    expect(lines[0]).toContain("ENOENT");
  });

  it("ohne Journal-Stream 503, ohne journalctl zu starten", async () => {
    const { journal, calls } = setup(false);
    expect(journal.available).toBe(false);
    await expect(journal.open("today", "UTC")).rejects.toMatchObject({ status: 503 });
    expect(calls).toEqual([]);
  });

  it("Abbruch nach Beginn: Stream endet mit Fehler, Warnung im Log", async () => {
    const { journal, lines, child } = setup();
    const opening = journal.open("today", "UTC");
    child().stdout.write("x\n");
    const stream = await opening;
    child().exit(2);
    await expect(gunzipped(stream)).rejects.toThrow("journalctl exited with 2");
    expect(lines).toEqual([expect.stringContaining('msg="journal export failed"')]);
  });

  it("bricht der Client ab, wird journalctl beendet, ohne Warnung", async () => {
    const { journal, lines, child } = setup();
    const opening = journal.open("today", "UTC");
    child().stdout.write("x\n");
    const stream = await opening;
    stream.destroy();
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(child().killed).toBe(true);
    expect(lines).toEqual([]);
  });
});
