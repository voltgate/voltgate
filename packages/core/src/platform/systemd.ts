// sd_notify über `systemd-notify` (Node kann keine Unix-Datagram-Sockets; daher NotifyAccess=all):
// READY=1 nach dem Start, WATCHDOG=1 alle 20 s aus der Event-Loop. Nur mit NOTIFY_SOCKET aktiv.
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { errorMessage } from "@voltgate/sdk/internal";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { CoreLogger } from "../logger.js";

export type NotifyExec = (command: string, args: string[]) => Promise<unknown>;

export interface SystemdNotifierOptions {
  /** Echtzeit-Uhr (der Watchdog folgt nie dem Zeitraffer) */
  clock: Clock;
  logger: CoreLogger;
  env?: NodeJS.ProcessEnv;
  exec?: NotifyExec;
}

/** Hälfte von WatchdogSec=60 mit Reserve für eine träge Event-Loop */
export const WATCHDOG_INTERVAL_MS = 20_000;

const execFileAsync = promisify(execFile);

export class SystemdNotifier {
  private timer: TimerHandle | null = null;
  private readonly exec: NotifyExec;

  constructor(private readonly opts: SystemdNotifierOptions) {
    this.exec = opts.exec ?? ((command, args) => execFileAsync(command, args));
  }

  get enabled(): boolean {
    return Boolean((this.opts.env ?? process.env).NOTIFY_SOCKET);
  }

  /** READY=1 und danach der Watchdog-Takt */
  async ready(): Promise<void> {
    if (!this.enabled) return;
    await this.send(["--ready", `--pid=${process.pid}`, "--status=voltgate läuft"]);
    this.timer = this.opts.clock.setInterval(
      () => void this.send(["WATCHDOG=1"]),
      WATCHDOG_INTERVAL_MS,
    );
  }

  stop(): void {
    this.timer?.cancel();
    this.timer = null;
  }

  /** Ein Fehler wird geloggt; ohne WATCHDOG startet systemd den Dienst ohnehin neu */
  private async send(args: string[]): Promise<void> {
    try {
      await this.exec("systemd-notify", args);
    } catch (err) {
      this.opts.logger.warn("systemd notify failed", { args: args[0], error: errorMessage(err) });
    }
  }
}
