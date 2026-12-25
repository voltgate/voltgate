import { createTestLogger, FakeClock } from "@voltgate/sdk/testing";
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { within } from "../src/clock.js";
import {
  closeHttp,
  HTTP_CLOSE_LIMIT_MS,
  waitForClose,
  WS_CLOSE_GRACE_MS,
} from "../src/server/shutdown.js";
import { startTestCore, type TestCore } from "./helpers.js";

/** Attrappe eines Sockets: `close()` setzt den Zustand und meldet `close` */
class FakeSocket extends EventEmitter {
  readonly CLOSED = 3;
  readyState = 1;

  close(): void {
    this.readyState = this.CLOSED;
    this.emit("close");
  }
}

describe("within", () => {
  it("liefert true, wenn das Promise rechtzeitig endet, und hebt den Timer auf", async () => {
    const clock = new FakeClock();
    expect(await within(clock, Promise.resolve(1), 1000)).toBe(true);
    expect(clock.pending).toBe(0);
  });

  it("zählt eine Ablehnung als Ende", async () => {
    const clock = new FakeClock();
    expect(await within(clock, Promise.reject(new Error("x")), 1000)).toBe(true);
    expect(clock.pending).toBe(0);
  });

  it("liefert false nach Ablauf der Frist", async () => {
    const clock = new FakeClock();
    const result = within(clock, new Promise(() => {}), 1000);
    clock.advance(999);
    clock.advance(1);
    expect(await result).toBe(false);
  });
});

describe("waitForClose", () => {
  it("liefert [], wenn alle Sockets schließen", async () => {
    const clock = new FakeClock();
    const sockets = [new FakeSocket(), new FakeSocket()];
    const result = waitForClose(sockets, WS_CLOSE_GRACE_MS, clock);
    sockets.forEach((socket) => socket.close());
    expect(await result).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  it("liefert ohne Sockets sofort []", async () => {
    expect(await waitForClose([], WS_CLOSE_GRACE_MS, new FakeClock())).toEqual([]);
  });

  it("liefert nach der Frist die noch offenen Sockets", async () => {
    const clock = new FakeClock();
    const [closing, silent] = [new FakeSocket(), new FakeSocket()];
    const result = waitForClose([closing, silent], WS_CLOSE_GRACE_MS, clock);
    closing.close();
    await clock.advanceAsync(WS_CLOSE_GRACE_MS);
    expect(await result).toEqual([silent]);
  });
});

describe("closeHttp", () => {
  it("loggt nichts, wenn der Server rechtzeitig schließt", async () => {
    const { logger, lines } = createTestLogger();
    const clock = new FakeClock();
    await closeHttp({ close: () => Promise.resolve() }, logger, clock);
    expect(lines).toEqual([]);
    expect(clock.pending).toBe(0);
  });

  it("warnt nach dem Limit, wenn der Server hängt", async () => {
    const { logger, lines } = createTestLogger();
    const clock = new FakeClock();
    const closing = closeHttp({ close: () => new Promise(() => {}) }, logger, clock);
    await clock.advanceAsync(HTTP_CLOSE_LIMIT_MS);
    await closing;
    expect(lines).toEqual(['level=warn msg="http close slow" limitMs=3000']);
  });

  it("warnt bei einem Fehler und wirft nicht", async () => {
    const { logger, lines } = createTestLogger();
    const app = { close: () => Promise.reject(new Error("boom")) };
    await expect(closeHttp(app, logger, new FakeClock())).resolves.toBeUndefined();
    expect(lines).toEqual(['level=warn msg="http close failed" error=boom']);
  });
});

describe("stopCore mit hängendem oder scheiterndem HTTP-Server", () => {
  /** Ersetzt `app.close` und stoppt den Core; danach das echte Schließen zum Aufräumen */
  async function stopWith(core: TestCore, close: () => Promise<unknown>) {
    const spy = vi.spyOn(core.app, "close").mockImplementation(close as never);
    const shutdown = vi.spyOn(core.ctx.control, "shutdown");
    const started = performance.now();
    try {
      await core.stop();
      return { ms: performance.now() - started, shutdown };
    } finally {
      spy.mockRestore();
      await core.app.close();
    }
  }

  it("setzt nach dem Limit die Regelung trotzdem zurück", { timeout: 10_000 }, async () => {
    const core = await startTestCore();
    const { ms, shutdown } = await stopWith(core, () => new Promise(() => {}));
    expect(ms).toBeLessThan(5000);
    expect(shutdown).toHaveBeenCalledOnce();
    expect(core.logs.some((line) => line.includes('msg="http close slow"'))).toBe(true);
  });

  it("setzt bei einem Fehler die Regelung trotzdem zurück", async () => {
    const core = await startTestCore();
    const { shutdown } = await stopWith(core, () => Promise.reject(new Error("boom")));
    expect(shutdown).toHaveBeenCalledOnce();
    expect(core.logs.some((line) => line.includes('msg="http close failed"'))).toBe(true);
  });
});
