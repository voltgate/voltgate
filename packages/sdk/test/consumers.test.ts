import { describe, expect, it } from "vitest";
import { controlledConsumers } from "../src/consumers.js";
import type { ConsumerStatus } from "../src/schema/control.js";

const consumer = (id: string, kind: ConsumerStatus["kind"], priority: number) =>
  ({ id, kind, priority }) as ConsumerStatus;

describe("controlledConsumers", () => {
  it("nach Priorität, ohne nur gemessene; die Eingabe bleibt unverändert", () => {
    const list = [
      consumer("pumpe", "switch", 3),
      consumer("tv", "meter", 1),
      consumer("wallbox", "charger", 2),
    ];
    expect(controlledConsumers(list).map((each) => each.id)).toEqual(["wallbox", "pumpe"]);
    expect(list.map((each) => each.id)).toEqual(["pumpe", "tv", "wallbox"]);
    expect(controlledConsumers([])).toEqual([]);
  });
});
