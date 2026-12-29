import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createChecklist } from "../../lib/release/checklist.mjs";
import { remaining, renderChecklist } from "../../lib/release/checklist-render.mjs";
import { createStepLog } from "../../lib/release/step-log.mjs";

const item = (id, status, more = {}) => ({
  id,
  label: id,
  phase: "prepare",
  status,
  estimateMs: 10_000,
  reason: null,
  progress: null,
  startedAt: null,
  durationMs: null,
  ...more,
});

const state = (items, more = {}) => ({
  heading: "release core 0.26.0 → 0.27.0",
  separator: "Rückfrage und Passwort",
  durations: {},
  view: null,
  startedAt: 0,
  items,
  ...more,
});

const render = (items, { now = 0, width = 100, ...more } = {}) =>
  renderChecklist(state(items, more), { width, now });

describe("renderChecklist", () => {
  it("zeigt je Zustand Zeichen, Dauer bzw. Grund und trennt die Phasen", () => {
    const lines = render([
      item("Build", "done", { durationMs: 7_200 }),
      item("Tests", "done", {
        durationMs: 134_000,
        unit: "Dateien",
        progress: { done: 278, total: 278 },
      }),
      item("Paket", "failed", { durationMs: 38_000 }),
      item("Vendor", "skipped", { reason: "--no-vendor" }),
      item("Entwurf", "open"),
      item("Signieren", "open", { phase: "publish" }),
    ]);
    expect(lines.slice(2)).toEqual([
      expect.stringMatching(/^✓ Build {2,}7 s$/),
      expect.stringMatching(/^✓ Tests +278\/278 Dateien +2:14 min$/),
      expect.stringMatching(/^✗ Paket {2,}38 s$/),
      expect.stringMatching(/^– Vendor +--no-vendor$/),
      "○ Entwurf",
      "  ── Rückfrage und Passwort ──",
      "○ Signieren",
    ]);
  });

  it("zählt den Fortschritt mit unit, sonst schätzt er mit ~ und höchstens 95 %", () => {
    const running = { startedAt: 0 };
    const counted = { ...running, unit: "Tests", progress: { done: 98, total: 206 } };
    expect(render([item("E2E", "running", counted)], { now: 82_000 })[2]).toMatch(
      /^▸ E2E +███████░░░░░░░░ {3}98\/206 Tests +1:22$/,
    );
    const half = render([item("Lint", "running", running)], { now: 5_000 })[2];
    expect(half).toMatch(/███████░░░░░░░░ {2}~50 % +0:05$/);
    expect(render([item("Lint", "running", running)], { now: 60_000 })[2]).toContain("~95 %");
    const measured = render([item("Lint", "running", running)], {
      now: 5_000,
      durations: { Lint: 20_000 },
    })[2];
    expect(measured).toContain("~25 %");
    const unknown = render([item("Docker", "running", { ...running, estimateMs: null })], {
      now: 5_000,
    })[2];
    expect(unknown).toMatch(/^▸ Docker +0:05$/);
  });

  it("nennt vergangene Zeit und Restzeit bis zur Rückfrage, Schritte ohne Messung als „ohne“", () => {
    const items = [
      item("Build", "running", { startedAt: 60_000 }),
      item("test:package", "open", { estimateMs: null }),
      item("Vendor", "open", { estimateMs: 70_000 }),
      item("Push", "open", { phase: "publish" }),
    ];
    expect(render(items, { now: 64_000 })[0]).toMatch(
      /^release core 0\.26\.0 .* 1:04 · noch ca\. 1:16 ohne test:package bis zur Rückfrage$/,
    );
    // Sind alle Schritte gemessen, stehen beide Versionen vollständig da, auch bei zweistelligen Minuten
    const measured = [item("test:package", "open", { estimateMs: 676_000 })];
    expect(render(measured, { now: 754_000 })[0]).toMatch(
      /^release core 0\.26\.0 → 0\.27\.0 +12:34 · noch ca\. 11:16 bis zur Rückfrage$/,
    );
    expect(render([item("Build", "done", { durationMs: 1 })], { now: 64_000 })[0]).toMatch(
      / 1:04$/,
    );
  });

  it("kürzt auf die Breite; Zeiten bleiben stehen", () => {
    const long = item("Vendor", "skipped", { reason: "x".repeat(200) });
    const running = item("Ein sehr langer Name eines Schritts", "running", { startedAt: 0 });
    const lines = render([long, running], { width: 40, now: 5_000 });
    expect(lines.every((line) => line.length <= 40)).toBe(true);
    expect(lines[2].endsWith("…")).toBe(true);
    expect(lines[3].endsWith(" 0:05")).toBe(true);
  });

  it("zeigt mit view nur die Schritte dieser Phase", () => {
    const items = [
      item("Build", "done", { durationMs: 1 }),
      item("Push", "open", { phase: "publish" }),
    ];
    expect(render(items, { view: "publish" })).toEqual(["○ Push"]);
  });
});

describe("remaining", () => {
  it("summiert offene Schritte der Vorbereitung und den Rest des laufenden", () => {
    const items = [
      item("a", "done"),
      item("b", "running", { startedAt: 1_000 }),
      item("c", "open"),
      item("d", "skipped"),
      item("e", "open", { phase: "publish" }),
    ];
    expect(remaining(items, { c: 4_000 }, 3_000)).toEqual({
      pending: true,
      ms: 12_000,
      unknown: [],
    });
    expect(remaining(items, { b: 500 }, 3_000).ms).toBe(10_000);
    expect(remaining([items[0]], {}, 0)).toEqual({ pending: false, ms: 0, unknown: [] });
  });
});

describe("createChecklist", () => {
  let dir;
  beforeEach(() => (dir = mkdtempSync(join(tmpdir(), "voltgate-release-list-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const STEPS = [
    { id: "lint", label: "Lint", phase: "prepare", estimateMs: 1_000 },
    { id: "test", label: "Unit-Tests", phase: "prepare", estimateMs: 1_000, unit: "Dateien" },
    { id: "e2e", label: "E2E", phase: "prepare", estimateMs: 1_000, skip: "--skip-e2e" },
    { id: "push", label: "Push", phase: "publish" },
  ];

  function setup(terminal = {}) {
    const clock = { t: 0 };
    const written = [];
    const saved = {};
    const list = createChecklist({
      heading: "release core",
      separator: "Rückfrage",
      steps: STEPS,
      out: { isTTY: false, ...terminal, write: (text) => written.push(text) },
      now: () => clock.t,
      log: createStepLog(dir),
      onDone: (id, ms) => (saved[id] = ms),
    });
    return { list, clock, saved, text: () => written.join("") };
  }

  it("schreibt ohne Terminal einfache Zeilen ohne Steuerzeichen", async () => {
    const { list, clock, saved, text } = setup();
    await list.step("lint", async () => {
      clock.t += 21_000;
    });
    await list.step("e2e", () => {
      throw new Error("darf nicht laufen");
    });
    await list.step("test", () => list.skip("test", "schon fertig"));
    list.pause();
    list.resume("publish");
    expect(text()).toBe(
      [
        "release core (4 Schritte)",
        "– [3/4] E2E --skip-e2e",
        "[1/4] Lint …",
        "✓ [1/4] Lint 21 s",
        "[2/4] Unit-Tests …",
        "– [2/4] Unit-Tests schon fertig",
        "",
      ].join("\n"),
    );
    expect(saved).toEqual({ lint: 21_000 });
  });

  it("zeigt bei einem Fehler die letzten Zeilen und den Pfad der Logdatei", async () => {
    const { list, saved, text } = setup();
    const run = list.step("test", () => {
      list.sink.line("::progress 1/2");
      list.sink.line("FAIL a.test.ts");
      throw new Error("npm run test endete mit 1");
    });
    await expect(run).rejects.toThrow("Unit-Tests: npm run test endete mit 1");
    expect(text()).toContain(
      `✗ [2/4] Unit-Tests 0 s\n\n  Letzte Zeilen (alles in ${join(dir, "test.log")}):\n    FAIL a.test.ts\n`,
    );
    expect(text()).not.toContain("::progress");
    expect(saved).toEqual({});
  });

  it("zeichnet im Terminal an derselben Stelle neu und gibt es für Rückfragen frei", async () => {
    const { list, text } = setup({ isTTY: true, columns: 80, rows: 40 });
    await list.step("test", () => {
      list.sink.line("::progress 1/2");
      list.print("Hinweis");
    });
    expect(text()).toContain("\x1b[7A\r");
    expect(text()).toContain("\x1b[JHinweis\n");
    expect(text()).toMatch(/1\/2 Dateien/);
    list.pause();
    const before = text().length;
    list.print("Veröffentlichen?");
    await list.step("push", async () => {});
    expect(text().slice(before)).toBe("Veröffentlichen?\n");
    list.resume("publish");
    list.pause();
    expect(text().slice(before)).toMatch(/✓ Push/);
    expect(text().slice(before)).not.toMatch(/Lint/);
  });

  it("nimmt die einfache Ausgabe, wenn das Fenster niedriger als die Liste ist", () => {
    const { list, text } = setup({ isTTY: true, columns: 80, rows: 5 });
    list.pause();
    expect(text()).toContain("release core (4 Schritte)");
    expect(text()).not.toContain("\x1b");
  });
});
