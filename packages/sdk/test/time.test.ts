import { describe, expect, it } from "vitest";
import { atLocalTime, timeOfDay } from "../src/time.js";

const BERLIN = "Europe/Berlin";
const NEW_YORK = "America/New_York";

describe("atLocalTime", () => {
  /** Ortszeit in Stunden → ISO-Zeitpunkt (UTC) */
  const at = (day: string, hours: number, timezone: string) =>
    new Date(atLocalTime(day, hours * 60, timezone)).toISOString().slice(0, 16);

  it.each([
    [BERLIN, "2027-03-28", ["2027-03-28T00:30", "2027-03-28T01:30", "2027-03-28T01:30"]],
    [NEW_YORK, "2027-03-14", ["2027-03-14T06:30", "2027-03-14T07:30", "2027-03-14T07:30"]],
  ])("%s, Beginn der Sommerzeit: 02:30 in der Lücke gilt als 03:30", (timezone, day, expected) => {
    expect([1.5, 2.5, 3.5].map((hours) => at(day, hours, timezone))).toEqual(expected);
    expect(timeOfDay(atLocalTime(day, 150, timezone), timezone)).toBe("03:30");
  });

  it.each([
    [BERLIN, "2027-10-31", ["2027-10-30T23:30", "2027-10-31T02:30"]],
    [NEW_YORK, "2027-11-07", ["2027-11-07T05:30", "2027-11-07T08:30"]],
  ])("%s, Ende der Sommerzeit: 01:30 und 03:30", (timezone, day, expected) => {
    expect([1.5, 3.5].map((hours) => at(day, hours, timezone))).toEqual(expected);
  });
});
