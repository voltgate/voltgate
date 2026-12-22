import { describe, expect, it } from "vitest";
import { checkOutlook, clipSlots } from "../../src/control/strategy-outlook.js";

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

describe("checkOutlook", () => {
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
