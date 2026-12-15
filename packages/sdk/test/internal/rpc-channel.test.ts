import { describe, expect, it } from "vitest";
import { HttpError, RpcChannel } from "../../src/internal/index.js";
import { FakeClock, flushPromises } from "../../src/testing/index.js";

/** Zwei verbundene Kanäle; Nachrichten laufen asynchron wie über einen MessagePort */
function pair(
  clock = new FakeClock(),
  options: { onRequest?: (m: string, p: unknown) => unknown } = {},
) {
  const events: [string, unknown][] = [];
  let b: RpcChannel | null = null;
  const a = new RpcChannel({
    clock,
    transport: { send: (text) => void queueMicrotask(() => b?.receive(text)) },
  });
  b = new RpcChannel({
    clock,
    transport: { send: (text) => void queueMicrotask(() => a.receive(text)) },
    onRequest: options.onRequest,
    onEvent: (event, payload) => events.push([event, payload]),
  });
  return { a, b, clock, events };
}

describe("RpcChannel", () => {
  it("ordnet Antworten der richtigen Anfrage zu", async () => {
    const { a } = pair(undefined, { onRequest: async (method, params) => ({ method, params }) });
    const [one, two] = await Promise.all([a.request("x", 1), a.request("y", 2)]);
    expect(one).toEqual({ method: "x", params: 1 });
    expect(two).toEqual({ method: "y", params: 2 });
  });

  it("gibt Fehler mit Code und Details weiter", async () => {
    const { a } = pair(undefined, {
      onRequest: () => {
        throw new HttpError(409, "conflict", "Nope", { id: "x" });
      },
    });
    await expect(a.request("x")).rejects.toMatchObject({
      code: "conflict",
      message: "Nope",
      details: { id: "x" },
    });
  });

  it("lehnt nach dem Timeout ab", async () => {
    const clock = new FakeClock();
    const { a } = pair(clock, { onRequest: () => new Promise(() => undefined) });
    const pending = a.request("slow", undefined, 2000);
    const assertion = expect(pending).rejects.toMatchObject({ code: "rpc-timeout", status: 504 });
    await flushPromises();
    clock.advance(2000);
    await assertion;
    expect(a.pendingCount).toBe(0);
  });

  it("lehnt offene Anfragen beim Schließen ab", async () => {
    const { a } = pair(undefined, { onRequest: () => new Promise(() => undefined) });
    const pending = a.request("x");
    a.close("worker exited");
    await expect(pending).rejects.toMatchObject({ code: "rpc-closed" });
    await expect(a.request("y")).rejects.toMatchObject({ code: "rpc-closed" });
  });

  it("verweigert Nachrichten über dem Größenlimit", async () => {
    const clock = new FakeClock();
    const channel = new RpcChannel({ clock, transport: { send: () => undefined }, maxBytes: 100 });
    await expect(channel.request("x", "a".repeat(200))).rejects.toMatchObject({
      code: "rpc-too-large",
    });
    const problems: string[] = [];
    const receiver = new RpcChannel({
      clock,
      transport: { send: () => undefined },
      maxBytes: 100,
      onProblem: (m) => problems.push(m),
    });
    receiver.receive("x".repeat(101));
    receiver.receive("{");
    receiver.receive(JSON.stringify({ type: "unknown" }));
    expect(problems).toHaveLength(3);
  });

  it("liefert Ereignisse und beantwortet ping mit pong", async () => {
    const clock = new FakeClock();
    const pongs: number[] = [];
    let b: RpcChannel | null = null;
    const a = new RpcChannel({
      clock,
      transport: { send: (t) => b?.receive(t) },
      onPong: (seq) => pongs.push(seq),
    });
    const events: unknown[] = [];
    b = new RpcChannel({
      clock,
      transport: { send: (t) => a.receive(t) },
      onEvent: (e, p) => events.push([e, p]),
    });
    a.ping(7);
    a.emit("ready", { routes: [] });
    expect(pongs).toEqual([7]);
    expect(events).toEqual([["ready", { routes: [] }]]);
  });
});
