// Karte „Regelung“: Einschaltschwelle eines Verbrauchers aus `ConsumerStatus.threshold`, Dialoge für
// Verbraucher und Speicher
import type { Asset, ConsumerStatus } from "@voltgate/sdk/schema";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { t } from "../src/store.js";
import { useCoreTexts } from "./core-texts.js";
import {
  button,
  click,
  type FakeCore,
  fakeCore,
  find,
  findAll,
  hold,
  mount as mountIn,
  signIn,
  twice,
} from "./fake-core.js";

await import("@voltgate/ui");
await import("../src/pages/devices/control-card.js");
type ControlCard = import("../src/pages/devices/control-card.js").DeviceControlCard;

type Threshold = NonNullable<ConsumerStatus["threshold"]>;

const ASSET: Asset = {
  ...{ id: "trockner", device: "plug", function: "consumer", name: "Trockner", icon: null },
  ...{ room: null, circuit: null, switchable: true, capability: "switch@1", settings: {} },
  ...{ sort: 0, created: 0 },
};
const consumer = (threshold: Threshold | null): ConsumerStatus => ({
  ...{ id: "trockner", name: "Trockner", kind: "switch", device: "plug", priority: 1 },
  ...{ mode: "smart", on: false, power: 0, quality: "good", current: null, learnedPower: null },
  ...{ sessionEnergy: 0, reason: null, reachable: true, manual: null, circuits: [] },
  ...{ directive: null, threshold },
});
const threshold = (watts: number | null, basis: Threshold["basis"]): Threshold => ({
  ...{ watts, need: watts, sunShare: 100, basis },
});

describe("voltgate-device-control-card: Einschalten ab Überschuss", () => {
  let restore: () => void;
  beforeAll(() => (restore = useCoreTexts()));
  afterAll(() => restore());
  beforeEach(() => {
    const detail = { consumer: consumer(null), settings: { nominalPower: 9999 } };
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json(detail)));
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  async function mount(value: Threshold | null): Promise<ControlCard> {
    const card = document.createElement("voltgate-device-control-card") as ControlCard;
    Object.assign(card, { asset: ASSET, consumer: consumer(value) });
    document.body.append(card);
    await vi.waitFor(() => expect(text(card)).toBeDefined());
    return card;
  }
  const text = (card: ControlCard) =>
    card.shadowRoot?.querySelector('[data-testid="threshold"]')?.textContent?.trim();

  it.each([
    ["Nennleistung", threshold(1440, "nominal"), "1,4 kW"],
    ["gelernt", threshold(500, "learned"), "500 W (Nennleistung gelernt)"],
    ["Wallbox", threshold(4140, "charger"), "4,1 kW (Mindestleistung der Wallbox)"],
    ["unbekannt", threshold(null, null), "Nennleistung unbekannt"],
    ["ohne „Schalten erlauben“", null, "–"],
  ])("%s", async (_name, value, expected) => {
    expect(text(await mount(value))).toBe(expected);
  });

  it("ein neuer Status zeigt den neuen Wert ohne Neuladen", async () => {
    const card = await mount(threshold(1000, "nominal"));
    expect(text(card)).toBe("1,0 kW");
    card.consumer = consumer(threshold(2000, "nominal"));
    await card.updateComplete;
    expect(text(card)).toBe("2,0 kW");
  });
});

describe("voltgate-device-control-card: „Bearbeiten“", () => {
  const CONSUMER = "/api/v1/consumers/trockner";
  const detail = { consumer: consumer(null), settings: { nominalPower: 2000 } };
  let core: FakeCore;
  beforeEach(() => {
    core = fakeCore({ [`GET ${CONSUMER}`]: detail });
    signIn();
  });
  afterEach(() => core.restore());

  async function edit(kind: ConsumerStatus["kind"] = "switch"): Promise<ControlCard> {
    const capability = kind === "charger" ? "charger@1" : "switch@1";
    const card = await mountIn<ControlCard>("voltgate-device-control-card", {
      ...{ asset: { ...ASSET, capability }, consumer: { ...consumer(null), kind } },
    });
    await click(button(card, t("shell.devices.control.edit")));
    return card;
  }

  it("zweimal auslösen ergibt eine Anfrage", async () => {
    const release = hold(core, `PUT ${CONSUMER}`, detail);
    const card = await edit();
    await twice(() => button(card, t("shell.devices.control.save")).click());
    expect(core.writes()).toHaveLength(1);
    await release();
    expect(card.editing).toBe(false);
  });

  it.each([
    ["einer Wallbox", "charger", ["Aus", "Zustand halten"]],
    ["einer Steckdose", "switch", ["Aus", "An", "Zustand halten"]],
  ] as const)("„Sicherer Zustand“ bei %s", async (_name, kind, labels) => {
    const card = await edit(kind);
    const field = find(card, "voltgate-form", '[data-key="safeState"]');
    // Ohne „keine Auswahl“ (leerer Wert): Dann gilt im Core der Default „Aus“
    const states = [...field.querySelectorAll("option")].filter((each) => each.value !== "");
    expect(states.map((each) => each.textContent.trim())).toEqual(labels);
  });
});

describe("voltgate-device-control-card: Speicher", () => {
  const PATH = "/api/v1/assets/speicher";
  const STORAGE: Asset = {
    ...{ ...ASSET, id: "speicher", device: "ess", function: "storage", name: "Speicher" },
    ...{ capability: "battery@1", settings: { reserveSoc: 10 } },
  };
  let core: FakeCore;
  beforeEach(() => {
    core = fakeCore({ [`PUT ${PATH}`]: {} });
    signIn();
  });
  afterEach(() => core.restore());

  it("„Reserve aus dem Netz halten“ ist ohne „Erweitert“ sichtbar und wird gespeichert", async () => {
    const card = await mountIn<ControlCard>("voltgate-device-control-card", { asset: STORAGE });
    expect(find(card, '[data-testid="keepReserve"]').textContent.trim()).toBe("Aus");
    await click(button(card, t("shell.devices.control.edit")));
    const label = "Reserve aus dem Netz halten";
    expect(find(card, "voltgate-form").shadowRoot?.querySelector("details")).toBeNull();
    await click(find(card, "voltgate-form", `voltgate-toggle[label="${label}"]`));
    await click(button(card, t("shell.devices.control.save")));
    expect(core.writes()).toEqual([
      {
        ...{ method: "PUT", path: PATH },
        body: expect.objectContaining({
          settings: expect.objectContaining({ reserveSoc: 10, keepReserve: true }),
        }),
      },
    ]);
    expect(card.editing).toBe(false);
  });

  it("„Halten, solange läuft“: Verbraucher über das Menü wählen, als Pill zeigen und speichern", async () => {
    const node = (value: string, label: string, type = "consumer") => ({ value, label, type });
    const nodes = [
      node("wallbox", "Wallbox"),
      node("trockner", "Trockner"),
      node("pv", "PV", "pv"),
    ];
    const settings = { holdWhile: ["trockner"] };
    const card = await mountIn<ControlCard>("voltgate-device-control-card", {
      ...{ asset: { ...STORAGE, settings }, nodes },
    });
    await click(button(card, t("shell.devices.control.edit")));
    const select = ["voltgate-form", "voltgate-multi-select"];
    const pills = () =>
      findAll(find(card, ...select), "button.chip").map((each) => each.textContent.trim());
    expect(pills()).toEqual(["Trockner"]);
    await click(find(card, ...select, "voltgate-more-menu", ".more"));
    await click(find(card, ...select, "voltgate-more-menu", '[data-value="wallbox"]'));
    expect(pills()).toEqual(["Wallbox", "Trockner"]);
    await click(button(card, t("shell.devices.control.save")));
    expect(core.writes()[0]?.body).toMatchObject({
      settings: { holdWhile: ["trockner", "wallbox"] },
    });
  });

  /** Wählt im Formular die Phasen und speichert */
  async function savePhases(settings: Asset["settings"], value: string) {
    const card = await mountIn<ControlCard>("voltgate-device-control-card", {
      asset: { ...STORAGE, settings },
      readings: { phases: 3 },
    });
    await click(button(card, t("shell.devices.control.edit")));
    const select = find<HTMLSelectElement>(card, "voltgate-form", '[data-key="phases"] select');
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await click(button(card, t("shell.devices.control.save")));
    return (core.writes()[0]?.body as { settings: Record<string, unknown> }).settings;
  }

  it("„Phasen“: Wert vom Gerät in der Lesansicht, im Formular setzen und wieder leeren", async () => {
    const card = await mountIn<ControlCard>("voltgate-device-control-card", {
      ...{ asset: STORAGE, readings: { phases: 3 } },
    });
    expect(find(card, '[data-testid="phases"]').textContent.trim()).toBe("3 (vom Gerät)");
    expect(await savePhases({}, "1")).toMatchObject({ phases: "1" });
  });

  it("„Phasen“ geleert: `null` entfernt das Feld im Core, es gilt wieder der Wert des Geräts", async () => {
    expect(await savePhases({ phases: "1" }, "")).toMatchObject({ phases: null });
  });
});
