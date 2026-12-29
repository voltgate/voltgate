import { describe, expect, it, vi } from "vitest";
import { guarded, Listeners } from "../src/internal/listeners.js";

const fail = () => {
  throw new Error("boom");
};

describe("guarded", () => {
  it("meldet einen geworfenen Fehler und ein abgelehntes Promise", async () => {
    const onError = vi.fn();
    guarded(fail, onError);
    expect(onError).toHaveBeenLastCalledWith(new Error("boom"));
    guarded(() => Promise.reject(new Error("später")), onError);
    await vi.waitFor(() => expect(onError).toHaveBeenLastCalledWith(new Error("später")));
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("meldet nichts ohne Fehler", async () => {
    const onError = vi.fn();
    guarded(() => 1, onError);
    guarded(() => Promise.resolve(), onError);
    await Promise.resolve();
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("Listeners", () => {
  it("ruft in der Reihenfolge der Anmeldung auf, bis zur Abmeldung", () => {
    const calls: string[] = [];
    const listeners = new Listeners<number>(fail);
    const remove = listeners.add((value) => calls.push(`a${value}`));
    listeners.add((value) => calls.push(`b${value}`));
    listeners.notify(1);
    remove();
    listeners.notify(2);
    expect(calls).toEqual(["a1", "b1", "b2"]);
  });

  it("ein Fehler im ersten Listener hält weder den zweiten noch den Aufrufer auf", () => {
    const onError = vi.fn();
    const second = vi.fn();
    const listeners = new Listeners<string>(onError);
    listeners.add(fail);
    listeners.add(second);
    listeners.notify("x");
    expect(second).toHaveBeenCalledWith("x");
    expect(onError).toHaveBeenCalledExactlyOnceWith(new Error("boom"));
  });

  it("ein abgelehntes Promise geht an onError", async () => {
    const onError = vi.fn();
    const listeners = new Listeners(onError);
    listeners.add(() => Promise.reject(new Error("boom")) as unknown as void);
    listeners.notify();
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith(new Error("boom")));
  });

  it("ein Listener darf sich im Aufruf abmelden, ohne dass der nächste ausfällt", () => {
    const listeners = new Listeners(fail);
    const first = vi.fn(() => remove());
    const second = vi.fn();
    const remove = listeners.add(first);
    listeners.add(second);
    listeners.notify();
    listeners.notify();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });
});
