import { describe, expect, it } from "vitest";
import { assetIcon } from "../../src/internal/asset-icon.js";

describe("assetIcon", () => {
  it("eigenes Symbol geht vor", () => {
    expect(assetIcon({ function: "consumer", icon: "fire" }, ["charger@1"])).toBe("fire");
  });

  it("Standard je Funktion, Wallbox als Auto", () => {
    const icon = (fn: Parameters<typeof assetIcon>[0]["function"], provides?: string[]) =>
      assetIcon({ function: fn, icon: null }, provides);
    expect(icon("grid")).toBe("grid");
    expect(icon("producer")).toBe("sun");
    expect(icon("storage")).toBe("battery");
    expect(icon("consumer", ["switch@1", "meter.power@1"])).toBe("plug");
    expect(icon("consumer", ["charger@1"])).toBe("car");
    expect(icon("measurement")).toBe("gauge");
    expect(icon("service")).toBe("tag");
    expect(icon("service", ["tariff.prices@1"])).toBe("tag");
    expect(icon("service", ["weather@1"])).toBe("cloud");
    expect(icon("service", ["forecast.pv@1"])).toBe("cloudsun");
  });
});
