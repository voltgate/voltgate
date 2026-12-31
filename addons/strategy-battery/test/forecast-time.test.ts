import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { dayText } from "../src/forecast-time.js";

interface Texts {
  forecast: { reason: Record<string, string>; outlook: Record<string, string> };
}
const texts = (lang: string) =>
  JSON.parse(readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), "utf8")) as Texts;

const TZ = "Europe/Berlin";
const NOW = Date.parse("2026-01-12T20:00:00+01:00");

describe("dayText", () => {
  it("unter 24 h nur die Uhrzeit, danach mit Tag in der Zeitzone des Hauses", () => {
    const at = (iso: string) => dayText(Date.parse(iso), NOW, TZ);
    expect(at("2026-01-13T19:45:00+01:00")).toEqual({ day: "", time: "19:45" });
    expect(at("2026-01-13T20:00:00+01:00")).toEqual({ day: "Tomorrow", time: "20:00" });
    expect(at("2026-01-14T00:15:00+01:00")).toEqual({ day: "DayAfter", time: "00:15" });
  });

  it("jeder Text mit Tag steht in beiden Sprachen", () => {
    for (const { forecast } of [texts("de"), texts("en")]) {
      for (const base of ["charge", "planned", "plannedHold", "saved"])
        for (const day of ["", "Tomorrow", "DayAfter"])
          expect(forecast.reason).toHaveProperty(`${base}${day}`);
      for (const key of ["chargeTomorrow", "chargeDayAfter", "holdTomorrow", "holdDayAfter"])
        expect(forecast.outlook).toHaveProperty(key);
    }
  });
});
