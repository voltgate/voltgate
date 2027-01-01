import { describe, expect, it } from "vitest";
import type { OutlookStorage } from "@voltgate/sdk/schema";
import { checkOutlook, clipSlots, clipStorage } from "../../src/control/strategy-outlook.js";

const H = 3_600_000;
const on = (start: number, end: number) => ({
  start: start * H,
  end: end * H,
  kind: "force-on" as const,
});

describe("clipSlots", () => {
  it("schneidet auf den Zeitraum, sortiert und verwirft leere Slots", () => {
    const slots = [on(30, 31), on(23, 25), on(-1, 1), on(-2, -1), on(5, 5)];
    expect(clipSlots(slots, 0, 24 * H)).toEqual([on(0, 1), on(23, 24)]);
  });

  it("legt gleichartige überlappende bzw. aneinanderstoßende zusammen, andere Art bleibt", () => {
    const min = (start: number, end: number, value: number) => ({
      ...{ start: start * H, end: end * H, kind: "min-power" as const, value },
    });
    const slots = [on(3, 4), on(1, 2), on(2, 3), on(3.5, 5), min(2, 3, 1400), min(3, 4, 2000)];
    expect(clipSlots(slots, 0, 24 * H)).toEqual([on(1, 5), min(2, 3, 1400), min(3, 4, 2000)]);
  });
});

/** Geplanter Ladestand mit den Punkten `[Stunde, Prozent]` */
const storage = (...points: [number, number][]): OutlookStorage => ({
  soc: points.map(([hour, value]) => ({ ts: hour * H, value })),
  ...{ reserveSoc: 10, chargePowerW: 4000, gridWh: 2200, demandWh: 12_400, pvWh: 5200 },
  ...{ targetSoc: 43, holdMs: 0, nextChargeAt: -H },
});

describe("clipStorage", () => {
  const curve = (...points: [number, number][]) => clipStorage(storage(...points), 0, 24 * H);

  it("sortiert und schneidet, die Ränder linear interpoliert; nextChargeAt davor bleibt", () => {
    expect(curve([30, 20], [-1, 50], [12, 30], [1, 40], [20, 30])).toEqual(
      storage([0, 45], [1, 40], [12, 30], [20, 30], [24, 26]),
    );
  });

  it("Punkte genau auf den Rändern bleiben einmal, ein kurzer Plan endet früher", () => {
    expect(curve([0, 50], [24, 20], [25, 10])).toEqual(storage([0, 50], [24, 20]));
    expect(curve([0, 50], [6, 20])).toEqual(storage([0, 50], [6, 20]));
  });

  it("weniger als zwei Punkte im Zeitraum bzw. kein Plan: null", () => {
    expect(curve([-2, 50], [-1, 40])).toBeNull();
    expect(curve([23, 50])).toBeNull();
    expect(clipStorage(undefined, 0, H)).toBeNull();
    expect(clipStorage(null, 0, H)).toBeNull();
  });
});

describe("checkOutlook", () => {
  it("nimmt einen geplanten Ladestand an und lehnt ungültige ab", () => {
    const check = (value: unknown) => checkOutlook({ slots: [], note: null, storage: value }, "x");
    const valid = storage([0, 50], [1, 100]);
    expect(check(valid)).toMatchObject({ ok: true, outlook: { storage: valid } });
    expect(check(null).ok).toBe(true);
    const invalid = [storage([0, 50], [1, 101]), storage([0, 50]), { ...valid, extra: 1 }];
    for (const value of invalid)
      expect(check(value)).toEqual({
        ok: false,
        problem: expect.stringMatching(/^invalid outlook: storage/),
      });
  });

  it("prüft Schema und Namensraum des Hinweises", () => {
    expect(checkOutlook({ slots: [on(1, 2)], note: { key: "x.note" } }, "x")).toMatchObject({
      ok: true,
    });
    expect(checkOutlook({ slots: [], note: { key: "y.note" } }, "x")).toEqual({
      ok: false,
      problem: 'note must start with "x."',
    });
    expect(
      checkOutlook({ slots: [{ start: 1, end: 2, kind: "boost" }], note: null }, "x"),
    ).toMatchObject({
      ok: false,
      problem: expect.stringMatching(/^invalid outlook: /),
    });
  });
});
