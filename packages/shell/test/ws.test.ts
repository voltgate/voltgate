import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  afterSnapshot,
  connectionCount,
  connectionKey,
  mergeDatapoints,
  SESSION_ENDED_EVENT,
  subscribe,
} from "../src/ws.js";

/** Nachgebauter WebSocket: Tests öffnen, schicken Ereignisse und schließen von Hand */
class FakeSocket extends EventTarget {
  static readonly all: FakeSocket[] = [];
  readonly OPEN = 1;
  readyState = 0;
  readonly sent: Record<string, unknown>[] = [];
  closedByClient = false;

  constructor(readonly url: string | URL) {
    super();
    FakeSocket.all.push(this);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closedByClient = true;
    this.drop(1000);
  }

  open(): void {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }

  event(topic: string, payload: unknown): void {
    const data = JSON.stringify({ type: "event", topic, payload });
    this.dispatchEvent(new MessageEvent("message", { data }));
  }

  drop(code: number): void {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code }));
  }
}

const point = (device: string, key: string, value: number) => ({
  ...{ device, capability: "meter.power@1", key, value },
  ...{ ts: 1, quality: "good", unit: "W" },
});

/** Mikrotasks abarbeiten (Snapshot für spätere Handler) */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const stops: (() => void)[] = [];
function sub(...args: Parameters<typeof subscribe>) {
  const stop = subscribe(...args);
  stops.push(stop);
  return stop;
}

beforeEach(() => {
  FakeSocket.all.length = 0;
  vi.stubGlobal("WebSocket", FakeSocket);
});

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  expect(connectionCount()).toBe(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("WebSocket der Shell", () => {
  it("Themen ohne Filter teilen sich einen Socket, Datenpunkte je Filter einen eigenen", () => {
    sub("site", vi.fn());
    sub("site", vi.fn());
    sub("site.live", vi.fn());
    sub("datapoints", vi.fn(), { capability: "forecast.pv@1" });
    sub("datapoints", vi.fn(), { capability: "forecast.pv@1" });
    sub("datapoints", vi.fn(), { capability: "tariff.prices@1" });
    expect(FakeSocket.all).toHaveLength(3);
    FakeSocket.all.forEach((socket) => socket.open());
    const [shared, pv, tariff] = FakeSocket.all;
    expect(String(shared?.url)).toMatch(/^ws:\/\/.+\/api\/v1\/ws$/);
    expect(shared?.sent).toEqual([
      { type: "subscribe", topic: "site" },
      { type: "subscribe", topic: "site.live" },
    ]);
    expect(pv?.sent).toEqual([
      { type: "subscribe", topic: "datapoints", filter: { capability: "forecast.pv@1" } },
    ]);
    expect(tariff?.sent).toHaveLength(1);
    expect(connectionKey("control", { capability: "x" })).toBe(connectionKey("site"));
  });

  it("verteilt Ereignisse an alle Handler; ein späterer Handler bekommt den letzten Stand", async () => {
    const first = vi.fn();
    sub("site.live", first);
    const socket = FakeSocket.all[0];
    socket?.open();
    // Abo nach dem Öffnen: sofort gesendet, kein zweiter Socket
    const control = vi.fn();
    sub("control", control);
    expect(socket?.sent.at(-1)).toEqual({ type: "subscribe", topic: "control" });
    socket?.event("site.live", { ts: 1 });
    socket?.event("site.live", { ts: 2 });
    expect(first.mock.calls).toEqual([[{ ts: 1 }], [{ ts: 2 }]]);
    const late = vi.fn();
    sub("site.live", late);
    expect(late).not.toHaveBeenCalled();
    await flush();
    expect(late.mock.calls).toEqual([[{ ts: 2 }]]);
    expect(socket?.sent.filter((m) => m.topic === "site.live")).toHaveLength(1);
    expect(FakeSocket.all).toHaveLength(1);
    expect(control).not.toHaveBeenCalled();
  });

  it("Datenpunkte: ein späterer Handler bekommt die zusammengeführten Werte", async () => {
    sub("datapoints", vi.fn(), { device: "wb" });
    const socket = FakeSocket.all[0];
    socket?.open();
    socket?.event("datapoints", {
      datapoints: [point("wb", "power", 1), point("wb", "energy", 5)],
    });
    socket?.event("datapoints", { datapoints: [point("wb", "power", 2)] });
    const late = vi.fn();
    sub("datapoints", late, { device: "wb" });
    await flush();
    expect(late.mock.calls).toEqual([
      [{ datapoints: [point("wb", "power", 2), point("wb", "energy", 5)] }],
    ]);
  });

  it("nach dem Wiederverbinden ersetzt der neue Snapshot den Stand", async () => {
    vi.useFakeTimers();
    sub("datapoints", vi.fn(), { device: "wb" });
    FakeSocket.all[0]?.open();
    FakeSocket.all[0]?.event("datapoints", { datapoints: [point("wb", "power", 1)] });
    FakeSocket.all[0]?.drop(1006);
    // Während der Trennung bekommt ein neuer Handler keinen veralteten Stand
    const during = vi.fn();
    sub("datapoints", during, { device: "wb" });
    await vi.advanceTimersByTimeAsync(0);
    expect(during).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3_000);
    const next = FakeSocket.all[1];
    next?.open();
    expect(next?.sent).toEqual([
      { type: "subscribe", topic: "datapoints", filter: { device: "wb" } },
    ]);
    next?.event("datapoints", { datapoints: [point("wb", "energy", 7)] });
    expect(during.mock.calls).toEqual([[{ datapoints: [point("wb", "energy", 7)] }]]);
    const late = vi.fn();
    sub("datapoints", late, { device: "wb" });
    await vi.advanceTimersByTimeAsync(0);
    expect(late.mock.calls).toEqual([[{ datapoints: [point("wb", "energy", 7)] }]]);
  });

  it("meldet ein Thema ab und schließt den Socket ohne Handler, ohne neuen Versuch", async () => {
    vi.useFakeTimers();
    const stopSite = subscribe("site", vi.fn());
    const stopLive = subscribe("site.live", vi.fn());
    const socket = FakeSocket.all[0];
    socket?.open();
    stopSite();
    expect(socket?.sent.at(-1)).toEqual({ type: "unsubscribe", topic: "site" });
    stopLive();
    expect(socket?.closedByClient).toBe(true);
    expect(connectionCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(FakeSocket.all).toHaveLength(1);
    // Ein neues Abo öffnet einen neuen Socket
    sub("site", vi.fn());
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("ein abgemeldeter Handler bekommt keine Ereignisse und keinen Snapshot mehr", async () => {
    sub("site", vi.fn());
    const socket = FakeSocket.all[0];
    socket?.open();
    socket?.event("site", { nodes: [] });
    const late = vi.fn();
    subscribe("site", late)();
    await flush();
    socket?.event("site", { nodes: [1] });
    expect(late).not.toHaveBeenCalled();
  });

  it("favorites: ein späterer Handler bekommt den Snapshot ohne Inhalt", async () => {
    sub("favorites", vi.fn());
    const socket = FakeSocket.all[0];
    socket?.open();
    socket?.event("favorites", { user: null });
    socket?.event("favorites", { user: 3 });
    const late = vi.fn();
    sub("favorites", late);
    await flush();
    expect(late.mock.calls).toEqual([[{ user: null }]]);
  });

  it("4401 meldet das Ende der Sitzung", () => {
    vi.useFakeTimers();
    const ended = vi.fn();
    window.addEventListener(SESSION_ENDED_EVENT, ended);
    sub("site", vi.fn());
    FakeSocket.all[0]?.open();
    FakeSocket.all[0]?.drop(4401);
    expect(ended).toHaveBeenCalledTimes(1);
    window.removeEventListener(SESSION_ENDED_EVENT, ended);
  });

  it("afterSnapshot übergeht das erste Ereignis; Datenpunkte zusammenführen", () => {
    const action = vi.fn();
    const handler = afterSnapshot(action);
    handler({});
    expect(action).not.toHaveBeenCalled();
    handler({});
    expect(action).toHaveBeenCalledTimes(1);
    const other = { ...point("wb", "power", 3), capability: "switch@1" };
    expect(
      mergeDatapoints({ datapoints: [point("wb", "power", 1)] }, { datapoints: [other] }),
    ).toEqual({ datapoints: [point("wb", "power", 1), other] });
    expect(mergeDatapoints(undefined, {})).toEqual({ datapoints: [] });
  });
});
