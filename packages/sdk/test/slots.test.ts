import { describe, expect, it } from "vitest";
import { slotAt, slotEnergy, sumSlots } from "../src/slots.js";

const H = 3_600_000;

describe("slotAt", () => {
  const slots = [
    { start: 0, end: H, price: 20 },
    { start: H, end: 2 * H, price: 30 },
    { start: 3 * H, end: 4 * H, price: 40 },
  ];

  it("Beginn eingeschlossen, Ende gehört zum nächsten Slot", () => {
    expect(slotAt(slots, 0)?.price).toBe(20);
    expect(slotAt(slots, H - 1)?.price).toBe(20);
    expect(slotAt(slots, H)?.price).toBe(30);
  });

  it("ohne Treffer undefined: davor, in einer Lücke, danach, leer", () => {
    for (const ts of [-1, 2 * H, 4 * H]) expect(slotAt(slots, ts)).toBeUndefined();
    expect(slotAt([], 0)).toBeUndefined();
  });
});

describe("slotEnergy", () => {
  it("zählt Slots anteilig im Zeitraum", () => {
    const slots = [
      { start: 0, end: H, value: 1000 },
      { start: H, end: 2 * H, value: 2000 },
    ];
    expect(slotEnergy(slots, 0, 2 * H)).toBe(3000);
    expect(slotEnergy(slots, H / 2, 1.5 * H)).toBe(1500);
    expect(slotEnergy(slots, 3 * H, 4 * H)).toBe(0);
  });
});

describe("sumSlots", () => {
  it("teilt an allen Grenzen und summiert überlappende Slots", () => {
    const a = [{ start: 0, end: H, value: 100 }];
    const b = [
      { start: H / 2, end: H, value: 50 },
      { start: 2 * H, end: 3 * H, value: 10 },
    ];
    expect(sumSlots([a, b])).toEqual([
      { start: 0, end: H / 2, value: 100 },
      { start: H / 2, end: H, value: 150 },
      { start: 2 * H, end: 3 * H, value: 10 },
    ]);
    expect(sumSlots([])).toEqual([]);
  });
});
