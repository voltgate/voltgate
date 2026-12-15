// Überwachung eines laufenden Addons: Start mit `init`, `ready`, Heartbeat, Neustart mit Backoff
import type { Clock, LogFields, TimerHandle } from "@voltgate/sdk";
import { errorMessage, type RpcChannel } from "@voltgate/sdk/internal";
import type { AddonInit, AddonReady, LogEvent } from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";
import type { AddonProcess, ExitInfo, RpcHandlers } from "./rpc.js";
import { Backoff, DEFAULT_TIMING, Heartbeat, realTiming, type WatchdogTiming } from "./watchdog.js";

export type RuntimeState = "starting" | "running" | "restarting" | "failed" | "stopped";

export interface RuntimeStatus {
  state: RuntimeState;
  error: string | null;
  restarts: number;
  /** Nächster Startversuch (Core-Uhr) bei `restarting`/`failed` */
  nextRetryAt: number | null;
}

export interface SupervisorOptions {
  id: string;
  clock: Clock;
  logger: CoreLogger;
  spawn: (handlers: RpcHandlers) => AddonProcess;
  init: () => AddonInit;
  onRequest: (method: string, params: unknown) => unknown;
  onReady: (ready: AddonReady) => void;
  onStatus: (status: RuntimeStatus) => void;
  /** Weitere Ereignisse des Addons (z. B. `datapoints.publish`), erst nach `ready` */
  onEvent?: (event: string, payload: unknown) => void;
  timing?: Partial<WatchdogTiming>;
}

interface Attempt {
  process: AddonProcess | null;
  heartbeat: Heartbeat | null;
  ready: boolean;
  timers: TimerHandle[];
  /** Grund, aus dem der Core das Addon beendet hat */
  reason?: string;
}

export class AddonSupervisor {
  private readonly timing: WatchdogTiming;
  private readonly backoff: Backoff;
  private current: Attempt | null = null;
  private restartTimer: TimerHandle | null = null;
  private stopping = false;
  private status: RuntimeStatus = { state: "stopped", error: null, restarts: 0, nextRetryAt: null };

  constructor(private readonly opts: SupervisorOptions) {
    this.timing = realTiming(opts.clock, { ...DEFAULT_TIMING, ...opts.timing });
    this.backoff = new Backoff(this.timing.backoffInitialMs, this.timing.backoffMaxMs);
  }

  start(): void {
    this.stopping = false;
    this.launch();
  }

  /** Kanal des laufenden Addons, `null` vor `ready` */
  get channel(): RpcChannel | null {
    return this.current?.ready ? (this.current.process?.channel ?? null) : null;
  }

  get state(): RuntimeStatus {
    return this.status;
  }

  /** Bittet um `stop` (5 s) und beendet dann den Worker bzw. Sidecar */
  async stop(): Promise<void> {
    this.stopping = true;
    this.restartTimer?.cancel();
    const attempt = this.current;
    if (attempt?.process) {
      if (attempt.ready) await this.requestStop(attempt.process);
      await attempt.process.kill();
    }
    this.setStatus({ state: "stopped", error: null, nextRetryAt: null });
  }

  private async requestStop(process: AddonProcess): Promise<void> {
    try {
      await process.channel.request("stop", {});
    } catch (err) {
      this.opts.logger.warn("addon stop failed", { addon: this.opts.id, error: errorMessage(err) });
    }
  }

  private launch(): void {
    const attempt: Attempt = { process: null, heartbeat: null, ready: false, timers: [] };
    this.current = attempt;
    if (this.status.state !== "failed" && this.status.state !== "restarting") {
      this.setStatus({ state: "starting", error: null, nextRetryAt: null });
    }
    try {
      attempt.process = this.opts.spawn(this.handlers(attempt));
      attempt.process.onExit((info) => this.exited(attempt, info));
      this.watch(attempt, attempt.process);
      attempt.process.channel.emit("init", this.opts.init());
    } catch (err) {
      attempt.reason = errorMessage(err);
      if (attempt.process) void attempt.process.kill();
      else this.exited(attempt, { code: null });
    }
  }

  private watch(attempt: Attempt, process: AddonProcess): void {
    const ping = (seq: number) => process.channel.ping(seq);
    attempt.heartbeat = new Heartbeat(this.opts.clock, this.timing, ping, (missed) =>
      this.terminate(attempt, `no heartbeat (${missed} missed)`, { missedHeartbeats: missed }),
    );
    attempt.heartbeat.start();
    const startTimeout = () =>
      this.terminate(attempt, `not ready within ${this.timing.startTimeoutMs} ms`);
    attempt.timers.push(this.opts.clock.setTimeout(startTimeout, this.timing.startTimeoutMs));
  }

  private handlers(attempt: Attempt): RpcHandlers {
    return {
      onRequest: this.opts.onRequest,
      onEvent: (event, payload) => this.event(attempt, event, payload),
      onPong: () => attempt.heartbeat?.pong(),
      onProblem: (message) =>
        this.opts.logger.warn("addon rpc problem", { addon: this.opts.id, error: message }),
    };
  }

  private event(attempt: Attempt, event: string, payload: unknown): void {
    if (attempt !== this.current) return;
    if (event === "ready") this.ready(attempt, payload as AddonReady);
    else if (event === "log") this.log(payload as LogEvent);
    else if (event === "fatal") this.terminate(attempt, (payload as { message: string }).message);
    else if (attempt.ready) this.opts.onEvent?.(event, payload);
  }

  private ready(attempt: Attempt, ready: AddonReady): void {
    attempt.ready = true;
    attempt.timers.forEach((timer) => timer.cancel());
    attempt.timers = [this.opts.clock.setTimeout(() => this.backoff.reset(), this.timing.stableMs)];
    this.setStatus({ state: "running", error: null, nextRetryAt: null });
    this.opts.onReady(ready);
  }

  private log({ level, msg, fields }: LogEvent): void {
    this.opts.logger[level](msg, { addon: this.opts.id, ...toLogFields(fields) });
  }

  /** Beendet den Versuch; der Neustart folgt in `exited` */
  private terminate(attempt: Attempt, reason: string, fields: LogFields = {}): void {
    if (attempt !== this.current || attempt.reason) return;
    attempt.reason = reason;
    this.opts.logger.warn("addon worker unresponsive", {
      addon: this.opts.id,
      reason,
      ...fields,
      action: "terminate",
    });
    void attempt.process?.kill();
  }

  private exited(attempt: Attempt, info: ExitInfo): void {
    attempt.heartbeat?.stop();
    attempt.timers.forEach((timer) => timer.cancel());
    if (attempt !== this.current || this.stopping) return;
    this.current = null;
    const error = attempt.reason ?? info.error ?? `exited with code ${String(info.code)}`;
    this.scheduleRestart(attempt.ready ? "restarting" : "failed", error);
  }

  private scheduleRestart(state: "restarting" | "failed", error: string): void {
    const delay = this.backoff.next();
    const nextRetryAt = this.opts.clock.now() + delay;
    this.setStatus({ state, error, restarts: this.status.restarts + 1, nextRetryAt });
    this.opts.logger.warn(state === "failed" ? "addon worker failed" : "addon worker restarting", {
      addon: this.opts.id,
      error,
      restartIn: `${Math.round(delay / 1000)}s`,
    });
    this.restartTimer = this.opts.clock.setTimeout(() => this.launch(), delay);
  }

  private setStatus(change: Partial<RuntimeStatus>): void {
    this.status = { ...this.status, ...change };
    this.opts.onStatus(this.status);
  }
}

/** Felder aus dem Worker: nur einfache Werte, Objekte als JSON */
function toLogFields(fields: Record<string, unknown> | undefined): LogFields {
  const result: LogFields = {};
  for (const [key, value] of Object.entries(fields ?? {})) {
    const simple = value === null || ["string", "number", "boolean"].includes(typeof value);
    result[key] = simple ? (value as LogFields[string]) : JSON.stringify(value);
  }
  return result;
}
