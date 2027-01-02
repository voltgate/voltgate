// Das Popup der Übersicht nennt die Grenze, unter der die Regelung keine Leistung lernt. Views können
// nicht aus dem Core importieren, deshalb steht der Wert dort ein zweites Mal
import { expect, it } from "vitest";
import { LEARN_MIN_POWER as shown } from "../../addons/view-overview/src/outlook-model.js";
import { LEARN_MIN_POWER as used } from "../../packages/core/src/control/consumer-state.js";

it("Übersicht und Regelung nennen dieselbe Lerngrenze", () => {
  expect(shown).toBe(used);
});
