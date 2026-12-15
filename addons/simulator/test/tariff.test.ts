import { createTestDeviceContext, FakeClock, flushPromises } from "@voltgate/sdk/testing";
import { describe, expect, it } from "vitest";
import { DEFAULT_PRICES, simTariff, tariffSlots } from "../src/tariff.js";

const TZ = "Europe/Berlin";

describe("sim-tariff", () => {
  it("liefert 96 Viertelstunden pro Tag mit dem Preis der Ortsstunde", () => {
    const now = Date.parse("2026-01-10T13:20:00+01:00");
    const slots = tariffSlots(now, DEFAULT_PRICES, TZ);
    expect(slots).toHaveLength(192);
    expect(slots[0]?.start).toBe(Date.parse("2026-01-10T00:00:00+01:00"));
    expect(slots.find((s) => s.start === Date.parse("2026-01-10T12:30:00+01:00"))?.price).toBe(18);
    expect(slots.at(-1)?.end).toBe(Date.parse("2026-01-12T00:00:00+01:00"));
  });

  it("hat am Tag der Zeitumstellung 92 Viertelstunden", () => {
    const now = Date.parse("2026-03-29T08:00:00+02:00");
    const slots = tariffSlots(now, DEFAULT_PRICES, TZ).filter(
      (s) => s.start < Date.parse("2026-03-30T00:00:00+02:00"),
    );
    expect(slots).toHaveLength(92);
    expect(slots.find((s) => s.start === Date.parse("2026-03-29T03:00:00+02:00"))?.price).toBe(
      DEFAULT_PRICES[3],
    );
  });

  it("meldet die Preise sofort und alle 15 min neu", async () => {
    const clock = new FakeClock(Date.parse("2026-01-10T23:50:00+01:00"));
    const ctx = createTestDeviceContext({ clock, type: "sim-tariff" });
    const prices = Array.from({ length: 24 }, (_, hour) => (hour === 3 ? 5 : 30));
    const handle = await simTariff.create(ctx, { prices, timezone: TZ });
    await handle.start?.();
    await flushPromises();
    expect(ctx.published).toHaveLength(1);
    await clock.advanceAsync(15 * 60_000);
    expect(ctx.published).toHaveLength(2);
    const { slots, currency } = ctx.latest("tariff.prices@1") as {
      slots: { start: number; price: number }[];
      currency: string;
    };
    expect(currency).toBe("EUR");
    expect(slots[0]?.start).toBe(Date.parse("2026-01-11T00:00:00+01:00"));
    expect(slots.filter((s) => s.price === 5)).toHaveLength(8);
    await handle.stop?.();
  });
});
