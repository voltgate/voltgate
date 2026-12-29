import { describe, expect, it, vi } from "vitest";
import { callListener, listenersOf } from "../src/listeners.js";

const fail = () => {
  throw new Error("boom");
};

describe("Fehlergrenze der Listener", () => {
  it("listenersOf loggt Name und Fehler und ruft die übrigen auf", () => {
    const logger = { error: vi.fn() };
    const second = vi.fn();
    const listeners = listenersOf<number>(logger, "token");
    listeners.add(fail);
    listeners.add(second);
    listeners.notify(7);
    expect(second).toHaveBeenCalledWith(7);
    expect(logger.error).toHaveBeenCalledExactlyOnceWith("token listener failed", {
      error: "boom",
    });
  });

  it("callListener ergänzt Felder, auch bei einem abgelehnten Promise", async () => {
    const logger = { error: vi.fn() };
    callListener(logger, "topic", fail, { topic: "consumers" });
    expect(logger.error).toHaveBeenLastCalledWith("topic listener failed", {
      topic: "consumers",
      error: "boom",
    });
    callListener(logger, "event", async () => fail(), { event: "x" });
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledTimes(2));
    expect(logger.error).toHaveBeenLastCalledWith("event listener failed", {
      event: "x",
      error: "boom",
    });
  });
});
