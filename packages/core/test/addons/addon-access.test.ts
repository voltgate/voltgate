import type { AddonHistoryQuery, HistoryImport } from "@voltgate/sdk/schema";
import { describe, expect, it, vi } from "vitest";
import { AddonAccessService } from "../../src/addons/addon-access.js";

const DAY = 86_400_000;
const BATCH = {} as HistoryImport;

function setup(permissions?: { location?: "read"; history?: "write" }) {
  const history = { series: vi.fn(() => "reihe"), import: vi.fn(() => "ergebnis") };
  const logger = { debug: vi.fn() };
  const access = new AddonAccessService({
    store: { get: (id: string) => ({ manifest: { id, permissions } }) } as never,
    system: {
      get: () => ({ latitude: 48.1, longitude: 11.6, timezone: "Europe/Berlin" }),
    } as never,
    history: history as never,
    logger,
  });
  return { access, history, logger };
}

const query = (span: number) =>
  ({ key: "grid.power", resolution: "15m", from: 1000, to: 1000 + span }) as AddonHistoryQuery;

describe("AddonAccessService: Standort", () => {
  it("Koordinaten nur mit permissions.location", () => {
    const { access, logger } = setup({ location: "read" });
    expect(access.location("a")).toEqual({ lat: 48.1, lon: 11.6, timezone: "Europe/Berlin" });
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it("sonst nur die Zeitzone, die Log-Zeile einmal je Addon", () => {
    const { access, logger } = setup();
    for (const addon of ["a", "a", "b", "a"])
      expect(access.location(addon)).toEqual({ lat: null, lon: null, timezone: "Europe/Berlin" });
    expect(logger.debug.mock.calls).toEqual(
      ["a", "b"].map((addon) => [
        "location without coordinates",
        { addon, reason: "permissions.location missing" },
      ]),
    );
  });
});

describe("AddonAccessService: Historie", () => {
  it("liest 1 ms bis 31 Tage", () => {
    const { access, history } = setup();
    for (const span of [1, 31 * DAY]) expect(access.queryHistory(query(span))).toBe("reihe");
    expect(history.series).toHaveBeenLastCalledWith(query(31 * DAY));
  });

  it("422 invalid-range außerhalb", () => {
    const { access, history } = setup();
    for (const span of [-1, 0, 31 * DAY + 1])
      expect(() => access.queryHistory(query(span))).toThrow(
        expect.objectContaining({ status: 422, code: "invalid-range" }),
      );
    expect(history.series).not.toHaveBeenCalled();
  });

  it("schreibt nur mit permissions.history", () => {
    const allowed = setup({ history: "write" });
    expect(allowed.access.importHistory("a", BATCH)).toBe("ergebnis");
    expect(allowed.history.import).toHaveBeenCalledWith("a", BATCH);
    const denied = setup({ location: "read" });
    expect(() => denied.access.importHistory("a", BATCH)).toThrow(
      expect.objectContaining({
        ...{ status: 403, code: "permission-denied", details: { permission: "history" } },
      }),
    );
    expect(denied.history.import).not.toHaveBeenCalled();
  });
});
