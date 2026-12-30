// Läufe der Verbraucher (rein): wann ein Gerät gestartet und wann es fertig ist. Anders als eine
// Sitzung (`history/sessions.ts`) endet ein Lauf mit der Arbeit, nicht erst mit dem Ausschalten bzw.
// Abstecken.
//   idle → starting → running → ending → fertig (Wallbox danach `done` bis zum Abstecken)
// Ohne aktuelle Werte und in Pausen durch voltgate bleibt ein Lauf stehen, er endet nie dadurch.
import { MAX_GAP_MS } from "../history/aggregate.js";

/** So lange muss ein Gerät arbeiten, bevor es als Lauf gilt */
export const RUN_MIN_MS = 60_000;
/** Danach entfällt ein Lauf, den voltgate selbst angehalten hat, ohne Meldung */
export const RUN_PAUSE_MAX_MS = 12 * 3_600_000;
/** Ein älterer gespeicherter Stand gilt nach einem Neustart nicht mehr */
export const RUN_STATE_MAX_AGE_MS = 12 * 3_600_000;

/** W·ms → Wh */
const WH = 3_600_000;

/** Woran ein Lauf erkannt wird: Leistung, Status der Wallbox oder nur der Schaltzustand */
export type RunSource = "power" | "charger" | "switch";

export interface RunInput {
  asset: string;
  name: string;
  source: RunSource;
  /** Läuft; `null` ohne aktuelle Werte */
  active: boolean | null;
  /** voltgate hat das Gerät im Modus Smart selbst ausgeschaltet (nicht bei Wallboxen) */
  paused: boolean;
  /** Nur Wallbox: Auto voll und freigegeben */
  complete?: boolean;
  /** Nur Wallbox: `false` = abgesteckt */
  plugged?: boolean;
  /** Leistung in W; `null` ohne gültigen Wert */
  power: number | null;
  /** Wartezeit bis „fertig“ */
  delayMs: number;
}

export interface RunRecord {
  asset: string;
  name: string;
  source: RunSource;
  start: number;
  end: number | null;
  /** Wh; `null` ohne Messung */
  energyWh: number | null;
}

export interface RunChange {
  kind: "started" | "finished";
  record: RunRecord;
}

type RunPhase = "starting" | "running" | "ending" | "done";

/** Stand eines Laufs, übersteht einen Neustart */
export interface StoredRun {
  source: RunSource;
  phase: RunPhase;
  /** Beginn der Phase */
  since: number;
  /** Erster Wert des Laufs */
  start: number;
  /** Letzter Wert, zu dem das Gerät arbeitete, und die Energie bis dahin */
  lastActive: number;
  activeEnergy: number | null;
  /** Energie seit dem Beginn [Wh]; `null` ohne Messung */
  energy: number | null;
  pausedSince: number | null;
}

export interface RunsState {
  saved: number;
  runs: Record<string, StoredRun>;
}

interface Run extends StoredRun {
  last: { ts: number; power: number | null } | null;
}

/** `hold`: keine Aussage oder Pause, `over`: arbeitet nicht mehr, `gone`: abgesteckt */
type Signal = "active" | "hold" | "over" | "gone";

/** Art der Erkennung aus den Capabilities der Verbindung; `null`, wenn keine passt */
export function runSourceOf(provides: readonly string[]): RunSource | null {
  if (provides.includes("charger@1")) return "charger";
  if (provides.includes("meter.power@1")) return "power";
  return provides.includes("switch@1") ? "switch" : null;
}

export class RunTracker {
  private readonly runs = new Map<string, Run>();
  private changes: RunChange[] = [];
  private dirty = false;

  /** Ein Zyklus; `dirty`, sobald eine Phase wechselt (dann lohnt das Speichern) */
  update(inputs: readonly RunInput[], now: number): { changes: RunChange[]; dirty: boolean } {
    this.changes = [];
    this.dirty = false;
    const seen = new Set(inputs.map((input) => input.asset));
    for (const id of [...this.runs.keys()]) if (!seen.has(id)) this.drop(id);
    for (const input of inputs) this.updateOne(input, now);
    return { changes: this.changes, dirty: this.dirty };
  }

  /** Läuft das Gerät gerade (auch während der Wartezeit und in einer Pause)? */
  isRunning(asset: string): boolean {
    const phase = this.runs.get(asset)?.phase;
    return phase === "running" || phase === "ending";
  }

  running(): Set<string> {
    return new Set([...this.runs.keys()].filter((id) => this.isRunning(id)));
  }

  state(now: number): RunsState {
    const runs = [...this.runs].map(([id, { last: _last, ...stored }]) => [id, stored] as const);
    return { saved: now, runs: Object.fromEntries(runs) };
  }

  /**
   * Stand nach einem Neustart. Die Zeit dazwischen zählt wie „ohne aktuelle Werte“: Ein begonnener
   * Lauf entfällt, eine Wartezeit beginnt neu. Eine fertige Wallbox bleibt es bis zum Abstecken.
   */
  restore(state: RunsState, now: number): void {
    const expired = now - state.saved > RUN_STATE_MAX_AGE_MS;
    for (const [id, stored] of Object.entries(state.runs)) {
      if (stored.phase === "starting" || (expired && stored.phase !== "done")) continue;
      const phase = stored.phase === "ending" ? "running" : stored.phase;
      this.runs.set(id, { ...stored, ...cappedTimes(stored, now), phase, last: null });
    }
  }

  private updateOne(input: RunInput, now: number): void {
    // Neue Capabilities der Verbindung: Der alte Lauf lässt sich nicht fortsetzen
    if (this.runs.get(input.asset)?.source !== input.source) this.drop(input.asset);
    const run = this.runs.get(input.asset);
    const signal = signalOf(input);
    if (!run) {
      if (signal === "active") this.begin(input, now);
      return;
    }
    advance(run, input, now);
    if (signal === "gone" || pauseExpired(run, input, now)) return this.drop(input.asset);
    if (signal === "active") markActive(run, now);
    this.step(run, input, signal, now);
  }

  private begin(input: RunInput, now: number): void {
    const energy = input.power === null ? null : 0;
    const run: Run = {
      ...{ source: input.source, phase: "starting", since: now, start: now, lastActive: now },
      ...{ activeEnergy: energy, energy, pausedSince: null },
      last: { ts: now, power: input.power },
    };
    this.runs.set(input.asset, run);
    this.dirty = true;
    if (input.source === "switch") this.start(run, input, now);
  }

  private step(run: Run, input: RunInput, signal: Signal, now: number): void {
    if (run.phase === "starting") return this.stepStarting(run, input, signal, now);
    if (run.phase === "running" && signal === "over") return this.stepOver(run, input, now);
    if (run.phase !== "ending") return;
    if (signal !== "over") this.enter(run, "running", now);
    else if (now - run.since >= input.delayMs) this.finish(run, input, now);
  }

  private stepStarting(run: Run, input: RunInput, signal: Signal, now: number): void {
    if (signal !== "active") this.drop(input.asset);
    else if (now - run.since >= RUN_MIN_MS) this.start(run, input, now);
  }

  /** Ein Schalter ohne Messung ist sofort fertig, alles andere erst nach der Wartezeit */
  private stepOver(run: Run, input: RunInput, now: number): void {
    if (input.source === "switch") this.finish(run, input, now);
    else this.enter(run, "ending", now);
  }

  private start(run: Run, input: RunInput, now: number): void {
    this.enter(run, "running", now);
    this.changes.push({ kind: "started", record: recordOf(run, input, null) });
  }

  private finish(run: Run, input: RunInput, now: number): void {
    this.changes.push({ kind: "finished", record: recordOf(run, input, run.lastActive) });
    if (input.source === "charger") this.enter(run, "done", now);
    else this.drop(input.asset);
  }

  private enter(run: Run, phase: RunPhase, now: number): void {
    run.phase = phase;
    run.since = now;
    this.dirty = true;
  }

  private drop(id: string): void {
    if (this.runs.delete(id)) this.dirty = true;
  }
}

function signalOf(input: RunInput): Signal {
  if (input.plugged === false) return "gone";
  if (input.active === null || input.paused) return "hold";
  if (input.active) return "active";
  // Angesteckt, aber weder ladend noch voll: gesperrt oder wartet auf Überschuss
  return input.source === "charger" && !input.complete ? "hold" : "over";
}

/** Energie seit dem letzten Zyklus; Lücken über `MAX_GAP_MS` oder ohne Leistung zählen nicht */
function advance(run: Run, input: RunInput, now: number): void {
  const { last } = run;
  if (input.power !== null) run.energy ??= 0;
  const dt = last ? now - last.ts : 0;
  if (input.power !== null && last && last.power !== null && dt > 0 && dt <= MAX_GAP_MS)
    run.energy = (run.energy ?? 0) + Math.max(0, ((last.power + input.power) / 2) * dt) / WH;
  run.last = { ts: now, power: input.power };
}

function markActive(run: Run, now: number): void {
  run.lastActive = now;
  run.activeEnergy = run.energy;
}

/** Führt den Beginn einer Pause nach; ohne aktuelle Werte bleibt er stehen */
function pauseExpired(run: Run, input: RunInput, now: number): boolean {
  if (input.paused) run.pausedSince ??= now;
  else if (input.active !== null) run.pausedSince = null;
  return run.pausedSince !== null && now - run.pausedSince > RUN_PAUSE_MAX_MS;
}

function recordOf(run: Run, input: RunInput, end: number | null): RunRecord {
  const { asset, name, source } = input;
  return { asset, name, source, start: run.start, end, energyWh: run.activeEnergy };
}

/** Zeitpunkte höchstens `now`, falls die Uhr nach dem Neustart früher steht */
function cappedTimes(run: StoredRun, now: number) {
  return {
    since: Math.min(run.since, now),
    start: Math.min(run.start, now),
    lastActive: Math.min(run.lastActive, now),
    pausedSince: run.pausedSince === null ? null : Math.min(run.pausedSince, now),
  };
}
