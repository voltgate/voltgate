// Verbindung des Addons zum Core: MessagePort im Worker-Thread, JSON-Zeilen auf stdio im Sidecar
import { createInterface } from "node:readline";
import { isAddonWorkerData } from "../internal/addon-worker.js";
import { parentPort, workerData } from "node:worker_threads";

/** Umgebungsvariable, mit der der Core einen Sidecar startet */
export const STDIO_ENV = "VOLTGATE_RPC";

export interface CoreConnection {
  send(text: string): void;
  onMessage(listener: (text: string) => void): void;
  /** Beendet das Addon (Worker-Thread bzw. Prozess) */
  exit(code: number): void;
}

/** null, wenn das Modul außerhalb des Cores geladen wird (Tests, Build) */
export function connectToCore(): CoreConnection | null {
  if (parentPort && isAddonWorkerData(workerData)) return portConnection(parentPort);
  if (process.env[STDIO_ENV] === "stdio") return stdioConnection();
  return null;
}

function portConnection(port: NonNullable<typeof parentPort>): CoreConnection {
  return {
    send: (text) => port.postMessage(text),
    onMessage: (listener) => port.on("message", (data) => listener(String(data))),
    exit: (code) => process.exit(code),
  };
}

function stdioConnection(): CoreConnection {
  const lines = createInterface({ input: process.stdin });
  lines.on("close", () => process.exit(0));
  return {
    send: (text) => void process.stdout.write(`${text}\n`),
    onMessage: (listener) => lines.on("line", listener),
    exit: (code) => process.exit(code),
  };
}
