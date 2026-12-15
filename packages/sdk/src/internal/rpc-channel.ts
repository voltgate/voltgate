// RPC-Kanal für beide Seiten (Core und Addon): Korrelation, Timeouts, Größenlimit, Heartbeat
import { Value } from "typebox/value";
import type { Clock, TimerHandle } from "../clock.js";
import { RPC_MAX_MESSAGE_BYTES, RpcMessage, type RpcErrorBody } from "../schema/rpc.js";
import { errorMessage, HttpError, isRecord } from "./errors.js";
import { realFloor } from "./real-floor.js";

/** Standard-Timeout einer Anfrage */
export const RPC_DEFAULT_TIMEOUT_MS = 10_000;

/** Überträgt fertige JSON-Texte (MessagePort oder eine Zeile auf stdio) */
export interface RpcTransport {
  send(text: string): void;
}

export interface RpcChannelOptions {
  transport: RpcTransport;
  clock: Clock;
  /** Beantwortet Anfragen der Gegenseite; Fehler gehen als `{code, message}` zurück */
  onRequest?: (method: string, params: unknown) => unknown;
  onEvent?: (event: string, payload: unknown) => void;
  onPong?: (seq: number) => void;
  /** Ungültige oder zu große Nachricht der Gegenseite */
  onProblem?: (message: string) => void;
  timeoutMs?: number;
  /** Abweichende Timeouts pro Methode */
  timeouts?: Record<string, number>;
  maxBytes?: number;
}

const STATUS: Record<string, number> = {
  "rpc-timeout": 504,
  "rpc-closed": 503,
  "rpc-too-large": 413,
  "unknown-method": 501,
  // Der Core verweigert eine Methode, für die das Manifest keine Berechtigung nennt
  "permission-denied": 403,
};

/** Fehler einer RPC-Anfrage; `code` stammt von der Gegenseite oder aus dem Kanal */
export class RpcError extends HttpError {
  override name = "RpcError";

  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(STATUS[code] ?? 502, code, message, details);
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: TimerHandle;
}

type Message = RpcMessage;

export class RpcChannel {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private closed: Error | null = null;

  constructor(private readonly opts: RpcChannelOptions) {}

  /** Anfrage an die Gegenseite; lehnt bei Timeout, Fehlerantwort oder `close` ab */
  request<T = unknown>(method: string, params?: unknown, timeoutMs?: number): Promise<T> {
    if (this.closed) return Promise.reject(this.closed);
    const id = this.nextId++;
    const ms = realFloor(
      this.opts.clock,
      timeoutMs ?? this.opts.timeouts?.[method] ?? this.opts.timeoutMs ?? RPC_DEFAULT_TIMEOUT_MS,
    );
    return new Promise<T>((resolve, reject) => {
      const timer = this.opts.clock.setTimeout(() => this.timeout(id, method, ms), ms);
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
      try {
        this.send({ type: "request", id, method, params });
      } catch (err) {
        this.settle(id, (p) => p.reject(err as Error));
      }
    });
  }

  emit(event: string, payload?: unknown): void {
    if (!this.closed) this.send({ type: "event", event, payload });
  }

  ping(seq: number): void {
    if (!this.closed) this.send({ type: "ping", seq });
  }

  /** Eingang eines JSON-Texts von der Gegenseite */
  receive(text: string): void {
    const message = this.parse(text);
    if (message) this.dispatch(message);
  }

  /** Lehnt alle offenen Anfragen ab; danach schlägt jede Anfrage sofort fehl */
  close(reason = "channel closed"): void {
    if (this.closed) return;
    this.closed = new RpcError("rpc-closed", reason);
    for (const id of [...this.pending.keys()]) {
      this.settle(id, (p) => p.reject(this.closed as Error));
    }
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  private send(message: Message): void {
    const text = JSON.stringify(message);
    const max = this.opts.maxBytes ?? RPC_MAX_MESSAGE_BYTES;
    if (text.length > max) {
      throw new RpcError("rpc-too-large", `RPC message exceeds ${max} bytes`, {
        size: text.length,
      });
    }
    this.opts.transport.send(text);
  }

  private parse(text: string): Message | null {
    const max = this.opts.maxBytes ?? RPC_MAX_MESSAGE_BYTES;
    if (text.length > max) return this.problem(`message exceeds ${max} bytes`);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      return this.problem(`invalid JSON: ${errorMessage(err)}`);
    }
    return Value.Check(RpcMessage, parsed) ? parsed : this.problem("unknown message");
  }

  private problem(message: string): null {
    this.opts.onProblem?.(message);
    return null;
  }

  private dispatch(message: Message): void {
    if (message.type === "request") void this.respond(message.id, message.method, message.params);
    else if (message.type === "response") this.settleResponse(message);
    else if (message.type === "event") this.opts.onEvent?.(message.event, message.payload);
    else if (message.type === "ping") this.send({ type: "pong", seq: message.seq });
    else this.opts.onPong?.(message.seq);
  }

  private async respond(id: number, method: string, params: unknown): Promise<void> {
    try {
      if (!this.opts.onRequest) throw new RpcError("unknown-method", `Unknown method ${method}`);
      const result = await this.opts.onRequest(method, params);
      this.send({ type: "response", id, result });
    } catch (err) {
      this.sendError(id, toErrorBody(err));
    }
  }

  /** Auch eine zu große Antwort wird als Fehler beantwortet, damit die Gegenseite nicht wartet */
  private sendError(id: number, error: RpcErrorBody): void {
    try {
      if (!this.closed) this.send({ type: "response", id, error });
    } catch (err) {
      this.problem(`response ${id} not sent: ${errorMessage(err)}`);
    }
  }

  private settleResponse(message: Extract<Message, { type: "response" }>): void {
    const { error } = message;
    this.settle(message.id, (p) =>
      error
        ? p.reject(new RpcError(error.code, error.message, error.details))
        : p.resolve(message.result),
    );
  }

  private timeout(id: number, method: string, ms: number): void {
    const err = new RpcError("rpc-timeout", `RPC ${method} timed out after ${ms} ms`, { method });
    this.settle(id, (p) => p.reject(err));
  }

  private settle(id: number, action: (pending: Pending) => void): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    this.pending.delete(id);
    pending.timer.cancel();
    action(pending);
  }
}

/** Fehler → `{code, message, details}`; unbekannte Fehler als `internal` */
export function toErrorBody(err: unknown): RpcErrorBody {
  if (err instanceof HttpError)
    return { code: err.code, message: err.message, details: err.details };
  if (isRecord(err) && typeof err.code === "string" && typeof err.message === "string") {
    return { code: err.code, message: err.message };
  }
  return { code: "internal", message: errorMessage(err) };
}
