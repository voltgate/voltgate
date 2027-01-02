import { describe, expect, it } from "vitest";
import { feedInPriceAt } from "../src/feed-in.js";

const START = { from: null, price: 7.7 };
const LATER = { from: "2029-06-01", price: 7.31 };
const LAST = { from: "2031-01-01", price: 0 };

describe("feedInPriceAt", () => {
  it("ohne Sätze und vor dem ersten Datum null", () => {
    expect(feedInPriceAt([], "2027-01-02")).toBeNull();
    expect(feedInPriceAt([LATER], "2029-05-31")).toBeNull();
  });

  it("ein Satz von Anfang an gilt an jedem Tag", () => {
    expect(feedInPriceAt([START], "1999-12-31")).toBe(7.7);
    expect(feedInPriceAt([START], "2099-01-01")).toBe(7.7);
  });

  it.each([
    ["Tag vor dem Wechsel", "2029-05-31", 7.7],
    ["Tag des Wechsels", "2029-06-01", 7.31],
    ["Tag danach", "2029-06-02", 7.31],
    ["Satz 0 ist ein Satz", "2031-01-01", 0],
  ])("%s, in jeder Reihenfolge", (_name, day, price) => {
    expect(feedInPriceAt([START, LATER, LAST], day)).toBe(price);
    expect(feedInPriceAt([LAST, START, LATER], day)).toBe(price);
    expect(feedInPriceAt([LATER, LAST, START], day)).toBe(price);
  });
});
