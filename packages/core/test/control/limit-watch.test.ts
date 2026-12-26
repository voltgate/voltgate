import { describe, expect, it } from "vitest";
import { LimitWatch } from "../../src/control/limit-watch.js";

const ofen = { consumer: "ofen", node: "kreis", mode: "on" } as const;
const wallbox = { consumer: "wallbox", node: "garage", mode: "smart" } as const;

describe("LimitWatch", () => {
  it("meldet Verletzungen beim Beginn und beim Ende, nicht je Aufruf", () => {
    const watch = new LimitWatch();
    expect(watch.update([ofen])).toEqual({ started: [ofen], ended: [] });
    expect(watch.update([ofen])).toEqual({ started: [], ended: [] });
    expect(watch.update([ofen, wallbox])).toEqual({ started: [wallbox], ended: [] });
    expect(watch.update([wallbox])).toEqual({ started: [], ended: [ofen] });
    expect(watch.update([])).toEqual({ started: [], ended: [wallbox] });
    expect(watch.update([ofen])).toEqual({ started: [ofen], ended: [] });
  });

  it("unterscheidet Verbraucher und Knoten", () => {
    const watch = new LimitWatch();
    watch.update([ofen]);
    const other = { consumer: "ofen", node: "netz", mode: "on" } as const;
    expect(watch.update([other])).toEqual({ started: [other], ended: [ofen] });
  });
});
