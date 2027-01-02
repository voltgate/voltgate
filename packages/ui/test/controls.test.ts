import { html } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/index.js";
import { VIEW_ICON_NAMES } from "@voltgate/sdk/schema";
import { ICON_NAMES, iconShapes, LEGACY_VIEW_ICONS } from "../src/icons.js";
import { setUiTexts, uiTexts } from "../src/texts.js";
import type { VoltgateAvatar } from "../src/voltgate-avatar.js";
import type { VoltgateBadge } from "../src/voltgate-badge.js";
import type { VoltgateBarList } from "../src/voltgate-bar-list.js";
import type { VoltgateButton } from "../src/voltgate-button.js";
import type { VoltgateCheckbox } from "../src/voltgate-checkbox.js";
import type { VoltgateDeviceRow } from "../src/voltgate-device-row.js";
import type { VoltgateDialog } from "../src/voltgate-dialog.js";
import type { VoltgateKpi } from "../src/voltgate-kpi.js";
import { chartConfig, translucent } from "../src/voltgate-chart.js";
import type { VoltgateChip } from "../src/voltgate-chip.js";
import type { VoltgateSearch } from "../src/voltgate-search.js";
import type { VoltgateIcon } from "../src/voltgate-icon.js";
import type { VoltgateIconPicker } from "../src/voltgate-icon-picker.js";
import type { VoltgateLockNote } from "../src/voltgate-lock-note.js";
import { consumerModeButtons, type VoltgateModeButtons } from "../src/voltgate-mode-buttons.js";
import type { VoltgateModeSwitch } from "../src/voltgate-mode-switch.js";
import type { VoltgateOptionTiles } from "../src/voltgate-option-tiles.js";
import type { VoltgatePageHeader } from "../src/voltgate-page-header.js";
import type { VoltgatePhaseBars } from "../src/voltgate-phase-bars.js";
import type { VoltgateSortableList } from "../src/voltgate-sortable-list.js";
import type { VoltgateStepper } from "../src/voltgate-stepper.js";
import type { VoltgateStar } from "../src/voltgate-star.js";
import type { VoltgateSteps } from "../src/voltgate-steps.js";
import type { VoltgateTabs } from "../src/voltgate-tabs.js";
import type { VoltgateToggle } from "../src/voltgate-toggle.js";

afterEach(() => document.body.replaceChildren());

async function mount<T extends HTMLElement & { updateComplete: Promise<boolean> }>(
  tag: string,
  setup: (el: T) => void,
): Promise<T> {
  const el = document.createElement(tag) as T;
  setup(el);
  document.body.append(el);
  await el.updateComplete;
  return el;
}

describe("voltgate-mode-buttons", () => {
  async function buttons(value: string, disabled = false) {
    const el = await mount<VoltgateModeButtons>("voltgate-mode-buttons", (e) => {
      e.options = [
        { value: "on", label: "An", icon: "power" },
        { value: "smart", label: "Smart", icon: "sun" },
      ];
      Object.assign(e, { value, label: "Modus", disabled });
    });
    const changes: string[] = [];
    el.addEventListener("voltgate-change", (e) =>
      changes.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    const button = (v: string) =>
      el.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-value=${v}]`)!;
    return { el, changes, button };
  }

  it("Gruppe mit Namen, Knöpfe mit Symbol und aria-pressed; ohne gedrückten Knopf aus", async () => {
    const { el, button } = await buttons("off");
    expect(el.shadowRoot!.querySelector("[role=group]")!.getAttribute("aria-label")).toBe("Modus");
    expect(button("on").getAttribute("aria-label")).toBe("An");
    expect(button("on").getAttribute("title")).toBe("An");
    expect(button("on").querySelector("voltgate-icon")!.getAttribute("name")).toBe("power");
    expect(button("on").getAttribute("aria-pressed")).toBe("false");
    expect(button("smart").getAttribute("aria-pressed")).toBe("false");
  });

  it("Klick wählt den Modus, ein Klick auf den gewählten schaltet aus", async () => {
    const { el, changes, button } = await buttons("smart");
    button("on").click();
    await el.updateComplete;
    expect(button("on").getAttribute("aria-pressed")).toBe("true");
    expect(button("smart").getAttribute("aria-pressed")).toBe("false");
    button("on").click();
    await el.updateComplete;
    expect(el.value).toBe("off");
    expect(changes).toEqual(["on", "off"]);
  });

  it("consumerModeButtons: ⏻ für An bzw. Aus in Grün, ☀ für Smart in Gelb", () => {
    expect(consumerModeButtons((mode) => `mode.${mode}`)).toEqual([
      { value: "on", icon: "power", tone: "success", label: "mode.on", offLabel: "mode.off" },
      { value: "smart", icon: "sun", tone: "smart", label: "mode.smart" },
    ]);
  });

  it("der gewählte Knopf zeigt den Modus als Wort in seiner Farbe, bei Aus ⏻ „Aus“ in Grau", async () => {
    const { el, button } = await buttons("smart");
    el.options = consumerModeButtons((mode) => ({ on: "An", smart: "Smart", off: "Aus" })[mode]);
    await el.updateComplete;
    const look = (v: string) => [
      button(v).querySelector(".word")?.textContent ?? null,
      button(v).getAttribute("style"),
    ];
    const tones = (tone: string, bg: string) =>
      `--tone: var(--voltgate-color-${tone}); --tone-bg: var(--voltgate-color-${bg})`;
    expect(look("smart")).toEqual(["Smart", tones("smart", "smart-subtle")]);
    expect(look("on")).toEqual([null, null]);
    button("smart").click();
    await el.updateComplete;
    expect(look("on")).toEqual(["Aus", tones("muted", "neutral-subtle")]);
    expect(button("on").getAttribute("aria-pressed")).toBe("false");
    expect(look("smart")).toEqual([null, null]);
    button("on").click();
    await el.updateComplete;
    expect(look("on")).toEqual(["An", tones("success", "success-subtle")]);
  });

  it("ohne `tone` und `offLabel`: gewählter Knopf in Textfarbe, bei Aus kein Wort", async () => {
    const { el, button } = await buttons("on");
    expect(button("on").getAttribute("style")).toContain("--tone-bg: var(--voltgate-color-text)");
    button("on").click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".word")).toBeNull();
  });

  it("disabled: Knöpfe gesperrt, kein Ereignis", async () => {
    const { changes, button } = await buttons("on", true);
    expect(button("smart").disabled).toBe(true);
    button("smart").click();
    expect(changes).toEqual([]);
  });
});

describe("voltgate-mode-switch", () => {
  const options = ["off", "smart", "on"].map((value) => ({ value, label: value.toUpperCase() }));

  it("wählt per Klick und Pfeiltaste und meldet voltgate-change", async () => {
    const el = await mount<VoltgateModeSwitch>("voltgate-mode-switch", (e) => {
      e.options = options;
      e.value = "off";
      e.label = "Modus";
    });
    const changes: string[] = [];
    el.addEventListener("voltgate-change", (e) =>
      changes.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    const buttons = el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button");
    buttons[2].click();
    await el.updateComplete;
    expect(el.value).toBe("on");
    expect(buttons[2].getAttribute("aria-checked")).toBe("true");
    el.shadowRoot!.querySelector("[role=radiogroup]")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    );
    await el.updateComplete;
    expect(changes).toEqual(["on", "off"]);
  });

  it("compact: Pille in der Tönung der Option öffnet die Auswahl, ein Klick wählt und schließt", async () => {
    const el = await mount<VoltgateModeSwitch>("voltgate-mode-switch", (e) => {
      e.options = [
        { value: "off", label: "Aus" },
        { value: "smart", label: "Smart", tone: "info" },
      ];
      e.value = "smart";
      e.label = "Modus";
      e.compact = true;
    });
    const pill = el.shadowRoot!.querySelector<HTMLButtonElement>("button.pill")!;
    expect(pill.dataset.tone).toBe("info");
    expect(pill.getAttribute("aria-label")).toBe("Modus: Smart");
    expect(el.shadowRoot!.querySelector("voltgate-dialog")).toBeNull();
    const changes: string[] = [];
    el.addEventListener("voltgate-change", (e) =>
      changes.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    pill.click();
    await el.updateComplete;
    const dialog = el.shadowRoot!.querySelector<VoltgateDialog>("voltgate-dialog")!;
    expect(dialog.open).toBe(true);
    el.shadowRoot!.querySelector<HTMLButtonElement>(
      "voltgate-dialog button[data-value=off]",
    )!.click();
    await el.updateComplete;
    expect(changes).toEqual(["off"]);
    expect(el.shadowRoot!.querySelector("voltgate-dialog")).toBeNull();
    expect(el.shadowRoot!.querySelector<HTMLButtonElement>("button.pill")!.dataset.tone).toBe(
      "neutral",
    );
  });
});

describe("voltgate-dialog", () => {
  it("öffnet modal, schließt über den Knopf und meldet voltgate-close", async () => {
    const el = await mount<VoltgateDialog>("voltgate-dialog", (e) => {
      e.heading = "Gerät hinzufügen";
      e.innerHTML = "<p>Inhalt</p>";
    });
    const dialog = el.shadowRoot!.querySelector("dialog")!;
    expect(dialog.open).toBe(false);
    el.open = true;
    await el.updateComplete;
    expect(dialog.open).toBe(true);
    expect(el.shadowRoot!.querySelector("h2")!.textContent).toBe("Gerät hinzufügen");
    // Die Rolle trägt das Element, damit der geslottete Inhalt zum Dialog gehört
    expect(el.getAttribute("role")).toBe("dialog");
    expect(el.getAttribute("aria-label")).toBe("Gerät hinzufügen");
    let closed = 0;
    el.addEventListener("voltgate-close", () => closed++);
    el.shadowRoot!.querySelector<HTMLButtonElement>("button.close")!.click();
    await el.updateComplete;
    expect(dialog.open).toBe(false);
    expect(el.open).toBe(false);
    expect(closed).toBe(1);
    expect(el.hasAttribute("role")).toBe(false);
  });

  it("spiegelt full als Attribut (Vollbild-Sheet auf dem Telefon)", async () => {
    const el = await mount<VoltgateDialog>("voltgate-dialog", (e) => (e.full = true));
    expect(el.hasAttribute("full")).toBe(true);
  });

  it("nimmt Icon, Unterzeile und Status in den Kopf auf; ohne sie bleibt er schlicht", async () => {
    const plain = await mount<VoltgateDialog>("voltgate-dialog", (e) => (e.heading = "Haus"));
    const part = (el: VoltgateDialog, selector: string) =>
      el.shadowRoot!.querySelector<HTMLElement>(selector)!;
    expect(part(plain, ".head").classList.contains("rich")).toBe(false);
    for (const area of [".subheading", ".status", ".actions"])
      expect(part(plain, area).hidden).toBe(true);

    const el = await mount<VoltgateDialog>("voltgate-dialog", (e) => {
      e.heading = "Hausbatterie";
      e.innerHTML = `<i slot="icon"></i><span slot="subheading">Keller</span><b slot="status">Halten</b>`;
    });
    await vi.waitFor(() => expect(part(el, ".head").classList.contains("rich")).toBe(true));
    for (const area of [".subheading", ".status"]) expect(part(el, area).hidden).toBe(false);
    expect(part(el, "h2").textContent).toBe("Hausbatterie");
    el.open = true;
    await el.updateComplete;
    expect(el.getAttribute("aria-label")).toBe("Hausbatterie");

    el.querySelector("b")!.remove();
    await vi.waitFor(() => expect(part(el, ".status").hidden).toBe(true));
  });

  it("schließt über die Eigenschaft ohne voltgate-close", async () => {
    const el = await mount<VoltgateDialog>("voltgate-dialog", (e) => (e.open = true));
    let closed = 0;
    el.addEventListener("voltgate-close", () => closed++);
    el.open = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("dialog")!.open).toBe(false);
    expect(closed).toBe(0);
  });
});

describe("voltgate-kpi", () => {
  it("zeigt Label, Wert und Zusatz mit getöntem Icon; strip ohne Zusatz", async () => {
    const el = await mount<VoltgateKpi>("voltgate-kpi", (e) => {
      Object.assign(e, { icon: "sun", tone: "pv", label: "PV", value: "6,7 kW", note: "Prognose" });
    });
    const root = el.shadowRoot!;
    expect(root.querySelector(".label")!.textContent).toBe("PV");
    expect(root.querySelector(".value")!.textContent).toBe("6,7 kW");
    expect(root.querySelector(".note")!.textContent).toBe("Prognose");
    expect(root.querySelector<HTMLElement>(".icon")!.getAttribute("style")).toContain(
      "var(--voltgate-color-pv)",
    );
    el.variant = "strip";
    await el.updateComplete;
    expect(el.getAttribute("variant")).toBe("strip");
    expect(root.querySelector(".note")).toBeNull();
  });

  it("warning: Wert gedämpft, Hinweis statt Zusatz; in strip als Icon mit Beschriftung", async () => {
    const el = await mount<VoltgateKpi>("voltgate-kpi", (e) => {
      Object.assign(e, { label: "PV", value: "3,0 kW", note: "Prognose", warning: "veraltet" });
    });
    const root = el.shadowRoot!;
    expect(root.querySelector(".value")!.classList.contains("outdated")).toBe(true);
    expect(root.querySelector(".note")).toBeNull();
    expect(root.querySelector(".warning")!.textContent).toBe("veraltet");
    expect(root.querySelector(".warning voltgate-icon")!.getAttribute("name")).toBe("alert");
    el.variant = "strip";
    await el.updateComplete;
    expect(root.querySelector(".warning")).toBeNull();
    expect(root.querySelector(".label [role=img]")!.getAttribute("aria-label")).toBe("veraltet");
    el.warning = "";
    await el.updateComplete;
    expect(root.querySelector("[role=img]")).toBeNull();
    expect(root.querySelector(".value")!.classList.contains("outdated")).toBe(false);
  });

  it("lässt im Ton nur Token-Namen zu", async () => {
    const el = await mount<VoltgateKpi>("voltgate-kpi", (e) => (e.tone = "pv; color: red"));
    expect(el.shadowRoot!.querySelector(".icon")!.getAttribute("style")).toContain(
      "var(--voltgate-color-primary)",
    );
  });
});

describe("voltgate-device-row", () => {
  it("zeigt Name, Status, Farbe der Funktion, den Slot control und rechts davon die Leistung", async () => {
    const el = await mount<VoltgateDeviceRow>("voltgate-device-row", (e) => {
      Object.assign(e, { fn: "storage", icon: "battery", name: "Speicher", status: "lädt" });
      e.power = "1,2 kW";
      e.innerHTML = '<button slot="control">Modus</button>';
    });
    const root = el.shadowRoot!;
    expect(root.querySelector(".name")!.textContent).toBe("Speicher");
    expect(root.querySelector(".status")!.textContent).toBe("lädt");
    expect(root.querySelector(".power")!.textContent).toBe("1,2 kW");
    expect(root.querySelector(".icon")!.getAttribute("style")).toContain(
      "--voltgate-color-battery",
    );
    const slot = root.querySelector<HTMLSlotElement>("slot[name=control]")!;
    expect(slot.assignedElements()).toHaveLength(1);
    expect(slot.nextElementSibling?.className).toBe("power");
    expect(root.querySelector(".favorite")).toBeNull();
  });

  it("Name ohne name-action als Text, mit name-action als Knopf mit Ereignis und Namen", async () => {
    const plain = await mount<VoltgateDeviceRow>("voltgate-device-row", (e) => {
      e.name = "PV";
    });
    expect(plain.shadowRoot!.querySelector("span.name")!.textContent).toBe("PV");
    expect(plain.shadowRoot!.querySelector("button")).toBeNull();
    const el = await mount<VoltgateDeviceRow>("voltgate-device-row", (e) => {
      e.name = "Trockner";
      e.setAttribute("name-action", "");
      e.setAttribute("name-label", "Trockner: Verhalten im Modus Smart");
    });
    const button = el.shadowRoot!.querySelector<HTMLButtonElement>("button.name")!;
    expect(button.textContent?.trim()).toBe("Trockner");
    expect(button.type).toBe("button");
    expect(button.getAttribute("aria-label")).toBe("Trockner: Verhalten im Modus Smart");
    const events: Event[] = [];
    const clicks: Event[] = [];
    el.addEventListener("voltgate-name-click", (e) => events.push(e));
    el.addEventListener("click", (e) => clicks.push(e));
    button.click();
    expect(events).toHaveLength(1);
    expect(events[0]?.composed).toBe(true);
    expect(clicks).toHaveLength(0);
  });

  it("Favorit: kleiner gefüllter Stern am Icon mit Namen", async () => {
    const el = await mount<VoltgateDeviceRow>("voltgate-device-row", (e) => {
      Object.assign(e, { name: "Trockner", favorite: true });
    });
    const mark = el.shadowRoot!.querySelector(".icon .favorite")!;
    expect(mark.getAttribute("role")).toBe("img");
    expect(mark.getAttribute("aria-label")).toBe("Favorite");
    expect(mark.querySelector("voltgate-star")!.hasAttribute("pressed")).toBe(true);
    expect(el.hasAttribute("favorite")).toBe(true);
  });
});

describe("voltgate-sortable-list", () => {
  async function list() {
    return mount<VoltgateSortableList<string>>("voltgate-sortable-list", (e) => {
      e.items = ["a", "b", "c"];
      e.keyOf = (item) => item;
      e.renderItem = (item) => html`<span>${item}</span>`;
    });
  }
  const press = (target: Element, key: string) =>
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  const handle = (el: Element, key: string) =>
    el.querySelector(`li[data-id="${key}"] .voltgate-sort-handle`)!;

  it("verschiebt mit Tastatur und meldet die neue Reihenfolge beim Ablegen", async () => {
    const el = await list();
    const orders: string[][] = [];
    el.addEventListener("voltgate-reorder", (e) =>
      orders.push((e as CustomEvent<{ order: string[] }>).detail.order),
    );
    press(handle(el, "a"), " ");
    press(handle(el, "a"), "ArrowDown");
    await el.updateComplete;
    press(handle(el, "a"), "ArrowDown");
    await el.updateComplete;
    expect(orders).toEqual([]);
    press(handle(el, "a"), " ");
    expect(orders).toEqual([["b", "c", "a"]]);
    expect([...el.querySelectorAll("li")].map((li) => li.dataset.id)).toEqual(["b", "c", "a"]);
  });

  it("stellt mit Escape die alte Reihenfolge wieder her", async () => {
    const el = await list();
    press(handle(el, "c"), "Enter");
    press(handle(el, "c"), "ArrowUp");
    await el.updateComplete;
    press(handle(el, "c"), "Escape");
    await el.updateComplete;
    expect(el.items).toEqual(["a", "b", "c"]);
  });

  it("ordnet beim Ziehen nach der Zeigerposition ein", async () => {
    const el = await list();
    const rows = [...el.querySelectorAll<HTMLElement>("li")];
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () => ({ top: index * 40, height: 40 }) as DOMRect;
    });
    const orders: string[][] = [];
    el.addEventListener("voltgate-reorder", (e) =>
      orders.push((e as CustomEvent<{ order: string[] }>).detail.order),
    );
    const grip = handle(el, "a");
    grip.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1 }));
    grip.dispatchEvent(new PointerEvent("pointermove", { clientY: 200 }));
    grip.dispatchEvent(new PointerEvent("pointerup"));
    expect(orders).toEqual([["b", "c", "a"]]);
  });
});

describe("voltgate-chart", () => {
  it("nutzt Token-Farben, Sekunden und Einheiten in der Sprache", () => {
    const { options, data } = chartConfig({
      timestamps: [0, 60_000],
      series: [{ label: "PV", values: [1200, 5800], color: "pv" }],
      unit: "W",
      locale: "de",
      colorOf: (token) => `var(${token})`,
      width: 300,
      height: 150,
    });
    expect(data).toEqual([
      [0, 60],
      [1200, 5800],
    ]);
    expect(options.series[1]).toMatchObject({ label: "PV", stroke: "var(pv)" });
    const valueAxis = options.axes![1].values as (u: unknown, splits: number[]) => string[];
    expect(valueAxis(undefined, [5800])).toEqual(["5,8 kW"]);
    expect(options.axes).toHaveLength(2);
    expect(options.scales).toBeUndefined();
  });

  it("zeichnet Prozent auf der zweiten Achse, gestrichelt und mit Fläche", () => {
    const { options } = chartConfig({
      timestamps: [0],
      series: [
        { label: "PV", values: [1], color: "pv", fill: true },
        { label: "SoC", values: [50], color: "battery", axis: "percent", dash: [5, 4] },
      ],
      ...{ unit: "W", locale: "de", colorOf: (token) => (token === "pv" ? "#c98a00" : token) },
      ...{ width: 300, height: 150 },
    });
    expect(options.scales?.pct).toEqual({ auto: false, range: [0, 100] });
    expect(options.series[1]).toMatchObject({ fill: "#c98a0038" });
    expect(options.series[2]).toMatchObject({ scale: "pct", dash: [5, 4] });
    expect(options.series[2]?.fill).toBeUndefined();
    const pct = options.axes![2];
    expect(pct).toMatchObject({ scale: "pct", side: 1 });
    const values = pct.values as (u: unknown, splits: number[]) => string[];
    expect(values(undefined, [-50, 0, 100])).toEqual(["", "0 %", "100 %"]);
  });

  const scalesOf = (watts: (number | null)[]) =>
    chartConfig({
      timestamps: watts.map((_, index) => index * 60_000),
      series: [
        { label: "Netz", values: watts },
        { label: "SoC", values: watts.map(() => 50), axis: "percent" },
      ],
      ...{ unit: "W", locale: "de", colorOf: (token) => token, width: 300, height: 150 },
    }).options.scales!;

  it.each([
    ["nur positiv", [1200, null, 5000]],
    ["gemischt", [-3000, 5000]],
    ["nur negativ", [-3000, -100]],
    ["nur null", [0, 0]],
  ])("legt die Nulllinie beider Achsen auf dieselbe Höhe: %s", (_name, watts) => {
    const { y, pct } = scalesOf(watts);
    const [yMin, yMax] = y.range as [number, number];
    const [pctMin, pctMax] = pct.range as [number, number];
    expect(pctMin / pctMax).toBeCloseTo(yMin / yMax);
    expect(pctMax).toBe(100);
    expect(yMin).toBeLessThanOrEqual(Math.min(...watts.map((v) => v ?? 0)));
    expect(yMax).toBeGreaterThanOrEqual(Math.max(...watts.map((v) => v ?? 0)));
    // Der Ladestand behält auch bei nur negativen Werten sichtbar Platz
    expect(yMax / (yMax - yMin)).toBeGreaterThan(0.3);
  });

  it("lässt die linke Achse ohne Werte weg und zeigt 0–100 %", () => {
    expect(scalesOf([null])).toEqual({ pct: { auto: false, range: [0, 100] } });
  });

  it("Zeitachse in der Zeitzone des Hauses: Beschriftung und Lage der Striche", () => {
    const axisOf = (timezone: string) => {
      const { options } = chartConfig({
        timestamps: [0],
        series: [],
        ...{ unit: "W", locale: "de", colorOf: (token) => token, width: 300, height: 150 },
        timezone,
      });
      const values = options.axes![0].values as (u: unknown, splits: number[]) => string[];
      const noon = Date.UTC(2026, 5, 1, 12) / 1000;
      return [values(undefined, [noon])[0], options.tzDate!(noon).getHours()];
    };
    expect(axisOf("Europe/Berlin")).toEqual(["14:00", 14]);
    expect(axisOf("America/New_York")).toEqual(["08:00", 8]);
  });

  it("mischt Farben ohne Hex-Wert über color-mix", () => {
    expect(translucent("rgb(1, 2, 3)", 0.22)).toBe(
      "color-mix(in srgb, rgb(1, 2, 3) 22%, transparent)",
    );
  });
});

describe("voltgate-chip", () => {
  it("trägt Rolle, aria-pressed und Farbe am Host und klickt per Tastatur", async () => {
    const el = await mount<VoltgateChip>("voltgate-chip", (e) => {
      e.textContent = "PV";
      e.color = "pv";
    });
    expect(el.getAttribute("role")).toBe("button");
    expect(el.getAttribute("aria-pressed")).toBe("false");
    expect(el.tabIndex).toBe(0);
    expect(el.style.getPropertyValue("--chip-color")).toBe("var(--voltgate-color-pv)");
    let clicks = 0;
    el.addEventListener("click", () => (clicks += 1));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    expect(clicks).toBe(1);
    el.selected = true;
    await el.updateComplete;
    expect(el.getAttribute("aria-pressed")).toBe("true");
    el.color = "x;red";
    await el.updateComplete;
    expect(el.style.getPropertyValue("--chip-color")).toBe("var(--voltgate-color-primary)");
  });
});

describe("voltgate-checkbox", () => {
  it("schaltet per Klick und Leertaste, aus „mixed“ wird angehakt; gesperrt nichts", async () => {
    const el = await mount<VoltgateCheckbox>("voltgate-checkbox", (e) => {
      e.indeterminate = true;
      e.textContent = "Küche · ganzer Raum";
    });
    const changes: boolean[] = [];
    el.addEventListener("voltgate-change", (e) =>
      changes.push((e as CustomEvent<{ checked: boolean }>).detail.checked),
    );
    const box = el.shadowRoot!.querySelector<HTMLElement>("[role=checkbox]")!;
    expect(box.getAttribute("aria-checked")).toBe("mixed");
    el.click();
    await el.updateComplete;
    expect(box.getAttribute("aria-checked")).toBe("true");
    box.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await el.updateComplete;
    expect(box.getAttribute("aria-checked")).toBe("false");
    el.disabled = true;
    await el.updateComplete;
    el.click();
    expect(changes).toEqual([true, false]);
    expect(box.getAttribute("aria-disabled")).toBe("true");
    expect(box.getAttribute("tabindex")).toBe("-1");
  });
});

describe("voltgate-toggle", () => {
  it("schaltet per Klick, Leertaste und Enter und meldet voltgate-change", async () => {
    const el = await mount<VoltgateToggle>("voltgate-toggle", (e) => (e.label = "Aktiv"));
    const changes: boolean[] = [];
    el.addEventListener("voltgate-change", (e) =>
      changes.push((e as CustomEvent<{ checked: boolean }>).detail.checked),
    );
    const sw = el.shadowRoot!.querySelector<HTMLElement>("[role=switch]")!;
    expect(sw.getAttribute("aria-label")).toBe("Aktiv");
    el.click();
    await el.updateComplete;
    expect(sw.getAttribute("aria-checked")).toBe("true");
    sw.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    sw.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    sw.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    expect(changes).toEqual([true, false, true]);
  });

  it("bleibt gesperrt bei disabled", async () => {
    const el = await mount<VoltgateToggle>("voltgate-toggle", (e) => (e.disabled = true));
    let changed = false;
    el.addEventListener("voltgate-change", () => (changed = true));
    el.click();
    await el.updateComplete;
    expect(el.checked).toBe(false);
    expect(changed).toBe(false);
    expect(el.shadowRoot!.querySelector("[role=switch]")!.getAttribute("tabindex")).toBe("-1");
  });
});

describe("voltgate-icon", () => {
  it("zeichnet die Formen eines bekannten Namens als SVG", async () => {
    const el = await mount<VoltgateIcon>("voltgate-icon", (e) => (e.name = "battery"));
    const svg = el.shadowRoot!.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(svg.getAttribute("width")).toBe("20");
    expect(svg.querySelector("rect")?.getAttribute("width")).toBe("17");
    expect(svg.querySelector("path")?.getAttribute("d")).toBe("M22 11v2M6 10v4M10 10v4");
    expect(el.getAttribute("aria-hidden")).toBe("true");
  });

  it("zeichnet alte Namen wie die neuen und Unbekanntes als Punkt", async () => {
    const tree = await mount<VoltgateIcon>("voltgate-icon", (e) => (e.name = "tree"));
    expect(tree.shadowRoot!.querySelectorAll("path")).toHaveLength(3);
    const unknown = await mount<VoltgateIcon>("voltgate-icon", (e) => {
      e.name = "unbekannt";
      e.size = 15;
    });
    const circle = unknown.shadowRoot!.querySelector("circle")!;
    expect(circle.getAttribute("r")).toBe("3");
    expect(unknown.shadowRoot!.querySelector("svg")!.getAttribute("width")).toBe("15");
  });

  it("hat für jedes Symbol aus views[].icon ein Icon", () => {
    for (const name of VIEW_ICON_NAMES) expect(iconShapes(name), name).toBeDefined();
    expect(ICON_NAMES.length + Object.keys(LEGACY_VIEW_ICONS).length).toBe(VIEW_ICON_NAMES.length);
  });
});

describe("voltgate-button", () => {
  it("rendert Variante link, Größe sm und ein Icon vor dem Text", async () => {
    const el = await mount<VoltgateButton>("voltgate-button", (e) => {
      e.variant = "link";
      e.size = "sm";
      e.icon = "download";
      e.textContent = "CSV";
    });
    expect(el.getAttribute("variant")).toBe("link");
    expect(el.getAttribute("size")).toBe("sm");
    const icon = el.shadowRoot!.querySelector("button voltgate-icon")!;
    expect(icon.getAttribute("name")).toBe("download");
    expect(icon.getAttribute("size")).toBe("15");
  });

  it("eigenes Symbol im Slot `icon` steht neben dem Text, nicht darin", async () => {
    const el = await mount<VoltgateButton>("voltgate-button", (e) => {
      e.innerHTML = '<voltgate-star slot="icon" static></voltgate-star>Favorit';
    });
    const slot = el.shadowRoot!.querySelector<HTMLSlotElement>("button > slot[name=icon]")!;
    expect(slot.assignedElements().map((each) => each.localName)).toEqual(["voltgate-star"]);
    expect(slot.nextElementSibling?.className).toBe("label");
  });

  it("rendert ohne Icon kein Icon-Element", async () => {
    const el = await mount<VoltgateButton>("voltgate-button", () => {});
    expect(el.shadowRoot!.querySelector("voltgate-icon")).toBeNull();
  });

  it("rendert mit href einen Link statt einer Schaltfläche", async () => {
    const el = await mount<VoltgateButton>("voltgate-button", (e) => (e.href = "#/login"));
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
    expect(el.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe("#/login");
  });

  it("spiegelt collapse und legt den Text in .label (mobil nur das Icon)", async () => {
    const el = await mount<VoltgateButton>("voltgate-button", (e) => {
      e.icon = "upload";
      e.collapse = true;
      e.textContent = "Addon hochladen";
    });
    expect(el.hasAttribute("collapse")).toBe(true);
    expect(el.shadowRoot!.querySelector("button .label slot")).not.toBeNull();
  });

  it("busy: gesperrt mit aria-busy, das Icon dreht sich bis zum Ende der Umdrehung", async () => {
    const el = await mount<VoltgateButton>("voltgate-button", (e) => {
      e.icon = "refresh";
      e.busy = true;
    });
    const button = el.shadowRoot!.querySelector("button")!;
    const icon = () => el.shadowRoot!.querySelector("voltgate-icon")!;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(icon().hasAttribute("spin")).toBe(true);
    // Aktion fertig: die laufende Umdrehung endet noch, dann steht das Icon
    el.busy = false;
    await el.updateComplete;
    expect(button.disabled).toBe(false);
    expect(button.hasAttribute("aria-busy")).toBe(false);
    expect(icon().hasAttribute("spin")).toBe(true);
    icon().dispatchEvent(new Event("animationiteration"));
    await el.updateComplete;
    expect(icon().hasAttribute("spin")).toBe(false);
  });

  it("busy bei reduzierter Bewegung: Icon hält sofort an", async () => {
    const reduced = vi.spyOn(window, "matchMedia");
    reduced.mockImplementation((query: string) => ({ matches: query.includes("reduce") }) as never);
    try {
      const el = await mount<VoltgateButton>("voltgate-button", (e) => {
        e.icon = "refresh";
        e.busy = true;
      });
      el.busy = false;
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("voltgate-icon")!.hasAttribute("spin")).toBe(false);
    } finally {
      reduced.mockRestore();
    }
  });

  it("busy-icon ersetzt das Icon nur während der Aktion", async () => {
    const el = await mount<VoltgateButton>("voltgate-button", (e) => {
      e.icon = "link";
      e.busyIcon = "refresh";
    });
    const name = () => el.shadowRoot!.querySelector("voltgate-icon")!.getAttribute("name");
    expect(name()).toBe("link");
    el.busy = true;
    await el.updateComplete;
    expect(name()).toBe("refresh");
    el.busy = false;
    await el.updateComplete;
    el.shadowRoot!.querySelector("voltgate-icon")!.dispatchEvent(new Event("animationiteration"));
    await el.updateComplete;
    expect(name()).toBe("link");
  });
});

describe("voltgate-badge", () => {
  it("spiegelt die Variante consumer als Attribut", async () => {
    const el = await mount<VoltgateBadge>("voltgate-badge", (e) => (e.variant = "consumer"));
    expect(el.getAttribute("variant")).toBe("consumer");
  });
});

describe("voltgate-mode-switch size", () => {
  it("rendert size=sm und wählt weiter per Pfeiltaste", async () => {
    const el = await mount<VoltgateModeSwitch>("voltgate-mode-switch", (e) => {
      e.options = ["off", "on"].map((value) => ({ value, label: value }));
      e.value = "off";
      e.size = "sm";
    });
    expect(el.getAttribute("size")).toBe("sm");
    el.shadowRoot!.querySelector("[role=radiogroup]")!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
    );
    await el.updateComplete;
    expect(el.value).toBe("on");
  });
});

describe("voltgate-page-header", () => {
  it("zeigt Titel, Unterzeile, Rückweg und Slots", async () => {
    const el = await mount<VoltgatePageHeader>("voltgate-page-header", (e) => {
      e.heading = "Addons";
      e.subtitle = "Geräte, Funktionen und Ansichten erweitern";
      e.backHref = "#/settings";
      e.backLabel = "Einstellungen";
      e.innerHTML = '<button slot="actions">CSV</button><nav slot="tabs">Reiter</nav>';
    });
    await el.updateComplete;
    const root = el.shadowRoot!;
    expect(root.querySelector("h1")?.textContent).toBe("Addons");
    expect(root.querySelector(".sub")?.textContent).toContain("Geräte, Funktionen");
    expect(root.querySelector<HTMLAnchorElement>(".crumb")?.getAttribute("href")).toBe(
      "#/settings",
    );
    expect(root.querySelector(".crumb")?.textContent).toContain("Einstellungen");
    const slot = (name: string) => root.querySelector<HTMLSlotElement>(`slot[name=${name}]`)!;
    expect(slot("actions").assignedElements()[0]?.textContent).toBe("CSV");
    expect(slot("tabs").assignedElements()).toHaveLength(1);
  });

  it("blendet leere Unterzeile und Reiter aus und meldet voltgate-theme-toggle", async () => {
    const el = await mount<VoltgatePageHeader>("voltgate-page-header", (e) => {
      e.heading = "Übersicht";
      e.theme = "dark";
    });
    const root = el.shadowRoot!;
    expect(root.querySelector<HTMLElement>(".sub")?.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>(".tabs")?.hidden).toBe(true);
    expect(root.querySelector(".crumb")).toBeNull();
    expect(root.querySelector(".theme voltgate-icon")?.getAttribute("name")).toBe("sun");
    let toggled = 0;
    document.body.addEventListener("voltgate-theme-toggle", () => toggled++);
    root.querySelector<HTMLButtonElement>(".theme")!.click();
    expect(toggled).toBe(1);
    expect(root.querySelector(".theme")?.getAttribute("aria-label")).toBe(uiTexts().themeToggle);
  });

  it("nutzt die von der Shell gesetzten Texte", async () => {
    setUiTexts({ themeToggle: "Hell oder dunkel", back: "Zurück" });
    const el = await mount<VoltgatePageHeader>("voltgate-page-header", (e) => {
      e.backHref = "#/a";
    });
    expect(el.shadowRoot!.querySelector(".crumb")?.textContent).toContain("Zurück");
    expect(el.shadowRoot!.querySelector(".theme")?.getAttribute("aria-label")).toBe(
      "Hell oder dunkel",
    );
  });
});

describe("voltgate-tabs", () => {
  it("markiert den aktiven Reiter mit aria-current", async () => {
    const el = await mount<VoltgateTabs>("voltgate-tabs", (e) => {
      e.label = "Addons";
      e.tabs = [
        { href: "#/addons", label: "Installiert", active: true },
        { href: "#/addons/marketplace", label: "Marketplace" },
      ];
    });
    const links = [...el.shadowRoot!.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual(["page", "false"]);
    expect(links[1]?.getAttribute("href")).toBe("#/addons/marketplace");
    expect(el.shadowRoot!.querySelector("nav")?.getAttribute("aria-label")).toBe("Addons");
  });
});

describe("voltgate-avatar", () => {
  it("zeigt Initialen bzw. das Icon user und nimmt nur Token-Namen als Ton", async () => {
    const el = await mount<VoltgateAvatar>("voltgate-avatar", (e) => (e.initials = "A"));
    const span = el.shadowRoot!.querySelector("span")!;
    expect(span.textContent?.trim()).toBe("A");
    expect(span.getAttribute("style")).toContain("var(--voltgate-color-primary)");
    const anon = await mount<VoltgateAvatar>("voltgate-avatar", (e) => {
      e.tone = "control-off;color:red";
    });
    const anonSpan = anon.shadowRoot!.querySelector("span")!;
    expect(anonSpan.querySelector("voltgate-icon")?.getAttribute("name")).toBe("user");
    expect(anonSpan.getAttribute("style")).not.toContain("red");
  });
});

describe("voltgate-search", () => {
  it("zeigt Lupe und Platzhalter, reicht input durch und übernimmt den Wert", async () => {
    const el = await mount<VoltgateSearch>("voltgate-search", (e) => {
      e.placeholder = "Addons suchen";
    });
    const input = el.shadowRoot!.querySelector("input")!;
    expect(el.shadowRoot!.querySelector("voltgate-icon")?.getAttribute("name")).toBe("search");
    expect(input.placeholder).toBe("Addons suchen");
    expect(input.getAttribute("aria-label")).toBe("Addons suchen");
    const values: string[] = [];
    el.addEventListener("input", () => values.push(el.value));
    input.value = "shelly";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    expect(values).toEqual(["shelly"]);
  });
});

describe("voltgate-stepper", () => {
  const changes = (el: HTMLElement) => {
    const values: number[] = [];
    el.addEventListener("voltgate-change", (e) =>
      values.push((e as CustomEvent<{ value: number }>).detail.value),
    );
    return values;
  };

  it("zählt per Knopf innerhalb der Grenzen und meldet voltgate-change", async () => {
    const el = await mount<VoltgateStepper>("voltgate-stepper", (e) => {
      e.value = 1;
      e.min = 1;
      e.max = 3;
      e.label = "Anzahl Etagen";
    });
    const values = changes(el);
    const [minus, plus] = el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button");
    expect(minus.disabled).toBe(true);
    plus.click();
    plus.click();
    await el.updateComplete;
    expect(el.value).toBe(3);
    expect(plus.disabled).toBe(true);
    plus.click();
    expect(values).toEqual([2, 3]);
    const spin = el.shadowRoot!.querySelector("[role=spinbutton]")!;
    expect(spin.getAttribute("aria-valuenow")).toBe("3");
    expect(spin.getAttribute("aria-label")).toBe("Anzahl Etagen");
    expect(minus.getAttribute("aria-label")).toBe(uiTexts().decrease);
  });

  it("Tastatur: Pfeile zählen, Pos1 und Ende springen an die Grenzen", async () => {
    const el = await mount<VoltgateStepper>("voltgate-stepper", (e) => {
      e.value = 2;
      e.min = 1;
      e.max = 6;
    });
    const values = changes(el);
    const spin = el.shadowRoot!.querySelector("[role=spinbutton]")!;
    for (const key of ["ArrowUp", "End", "ArrowRight", "Home", "ArrowDown", "Tab"]) {
      spin.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    }
    expect(values).toEqual([3, 6, 1]);
  });

  it("gesperrt: kein Ereignis", async () => {
    const el = await mount<VoltgateStepper>("voltgate-stepper", (e) => {
      e.value = 2;
      e.disabled = true;
    });
    const values = changes(el);
    el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button")[1].click();
    expect(values).toEqual([]);
  });
});

describe("voltgate-icon-picker", () => {
  const options = ["home", "washer", "box"].map((value) => ({ value, label: `Symbol ${value}` }));

  it("Radiogruppe: Klick und Pfeiltaste wählen, Ereignis voltgate-change", async () => {
    const el = await mount<VoltgateIconPicker>("voltgate-icon-picker", (e) => {
      e.options = options;
      e.value = "home";
      e.label = "Symbol";
    });
    const values: string[] = [];
    el.addEventListener("voltgate-change", (e) =>
      values.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    const group = el.shadowRoot!.querySelector("[role=radiogroup]")!;
    expect(group.getAttribute("aria-label")).toBe("Symbol");
    const radios = el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=radio]");
    expect(radios).toHaveLength(3);
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(radios[1].getAttribute("aria-label")).toBe("Symbol washer");
    radios[2].click();
    await el.updateComplete;
    expect(radios[2].getAttribute("aria-checked")).toBe("true");
    group.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(values).toEqual(["box", "home"]);
  });

  it("ohne Wert ist das erste Symbol per Tab erreichbar", async () => {
    const el = await mount<VoltgateIconPicker>("voltgate-icon-picker", (e) => {
      e.options = options;
    });
    const tabbable = [...el.shadowRoot!.querySelectorAll("[role=radio]")].map((r) =>
      r.getAttribute("tabindex"),
    );
    expect(tabbable).toEqual(["0", "-1", "-1"]);
  });
});

describe("voltgate-phase-bars", () => {
  it("mit Phasenwerten: drei Balken in %, über 85 % rot", async () => {
    const el = await mount<VoltgatePhaseBars>("voltgate-phase-bars", (e) => {
      e.currents = [16, 5.2, 0];
      e.max = 16;
    });
    const rows = [...el.shadowRoot!.querySelectorAll(".row")];
    expect(rows.map((row) => row.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "L1 100 %",
      "L2 33 %",
      "L3 0 %",
    ]);
    const bars = el.shadowRoot!.querySelectorAll<HTMLElement>(".bar i");
    expect([...bars].map((bar) => bar.hasAttribute("data-warn"))).toEqual([true, false, false]);
    expect(bars[1]?.style.width).toBe("33%");
  });

  it("ohne Phasenwerte: ein Balken „max. Phase“ mit Hinweis, über 100 % gekappt", async () => {
    const el = await mount<VoltgatePhaseBars>("voltgate-phase-bars", (e) => {
      e.a = 40;
      e.max = 35;
    });
    const rows = el.shadowRoot!.querySelectorAll(".row");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain(uiTexts().maxPhase);
    expect(rows[0]?.getAttribute("data-pct")).toBe("114");
    expect(el.shadowRoot!.querySelector<HTMLElement>(".bar i")?.style.width).toBe("100%");
    expect(el.shadowRoot!.querySelector(".hint")?.textContent).toBe(uiTexts().phaseEstimated);
  });

  it("abgeleitete Phasenwerte: drei Balken mit Hinweis, gemessene ohne", async () => {
    const el = await mount<VoltgatePhaseBars>("voltgate-phase-bars", (e) => {
      e.currents = [10, 9.5, 11.2];
      e.max = 16;
      e.estimated = true;
    });
    expect(el.shadowRoot!.querySelectorAll(".row")).toHaveLength(3);
    expect(el.shadowRoot!.querySelector(".hint")?.textContent).toBe(uiTexts().phasesDerived);
    el.estimated = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".hint")?.textContent).toBe("");
  });
});

describe("voltgate-bar-list", () => {
  it("Balken relativ zum größten Wert, Werte formatiert, Farbe consumer", async () => {
    const el = await mount<VoltgateBarList>("voltgate-bar-list", (e) => {
      e.items = [
        { label: "Garage", value: 15.7, unit: "kWh" },
        { label: "Waschküche", value: 4.6, unit: "kWh" },
        { label: "Übrige", value: 0, unit: "kWh" },
      ];
      e.decimals = 1;
      e.label = "Verbrauch nach Raum";
    });
    const items = [...el.shadowRoot!.querySelectorAll("li")];
    expect(items.map((li) => li.querySelector(".name")!.textContent)).toEqual([
      "Garage",
      "Waschküche",
      "Übrige",
    ]);
    expect(items.map((li) => li.querySelector(".value")!.textContent)).toEqual([
      "15,7 kWh",
      "4,6 kWh",
      "0,0 kWh",
    ]);
    const widths = items.map((li) => li.querySelector<HTMLElement>(".bar i")!.style.width);
    expect(widths).toEqual(["100%", "29%", "0%"]);
    expect(items[0].querySelector<HTMLElement>(".bar i")!.style.background).toContain("consumer");
    expect(items[1].getAttribute("aria-label")).toBe("Waschküche: 4,6 kWh");
  });

  it("ohne Einträge eine leere Liste", async () => {
    const el = await mount<VoltgateBarList>("voltgate-bar-list", () => undefined);
    expect(el.shadowRoot!.querySelectorAll("li")).toHaveLength(0);
  });
});

describe("voltgate-steps", () => {
  it("erledigt, aktiv mit aria-current und offen", async () => {
    const el = await mount<VoltgateSteps>("voltgate-steps", (e) => {
      e.steps = ["1 · Gerät", "2 · Verbindung", "3 · Einordnen"];
      e.current = 1;
      e.label = "Schritte";
    });
    const items = [...el.shadowRoot!.querySelectorAll("li")];
    expect(items.map((li) => li.className)).toEqual(["done", "on", ""]);
    expect(items.map((li) => li.getAttribute("aria-current"))).toEqual(["false", "step", "false"]);
    expect(items[1].textContent.trim()).toBe("2 · Verbindung");
    expect(el.shadowRoot!.querySelector("ol")!.getAttribute("aria-label")).toBe("Schritte");
  });
});

describe("voltgate-lock-note", () => {
  it("Schloss, fetter Titel und Text im Slot", async () => {
    const el = await mount<VoltgateLockNote>("voltgate-lock-note", (e) => {
      e.heading = "Nur Messen.";
      e.textContent = "Schalten ist nicht erlaubt.";
    });
    expect(el.shadowRoot!.querySelector("voltgate-icon")!.getAttribute("name")).toBe("lock");
    expect(el.shadowRoot!.querySelector("b")!.textContent).toBe("Nur Messen.");
    expect(el.shadowRoot!.querySelector("slot")).not.toBeNull();
  });
});

describe("voltgate-option-tiles", () => {
  const options = [
    { value: "consumer", label: "Verbraucher", icon: "plug", color: "consumer" },
    { value: "producer", label: "Erzeuger", icon: "sun", color: "pv", disabled: true },
    { value: "measurement", label: "Messpunkt", icon: "gauge", color: "home" },
  ];

  it("gesperrte Kacheln sind nicht wählbar, Pfeiltasten überspringen sie", async () => {
    const el = await mount<VoltgateOptionTiles>("voltgate-option-tiles", (e) => {
      e.options = options;
      e.value = "consumer";
      e.label = "Funktion";
    });
    const values: string[] = [];
    el.addEventListener("voltgate-change", (e) =>
      values.push((e as CustomEvent<{ value: string }>).detail.value),
    );
    const radios = el.shadowRoot!.querySelectorAll<HTMLButtonElement>("[role=radio]");
    expect(el.shadowRoot!.querySelector("[role=radiogroup]")!.getAttribute("aria-label")).toBe(
      "Funktion",
    );
    expect(radios[1].disabled).toBe(true);
    radios[1].click();
    expect(values).toEqual([]);
    radios[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await el.updateComplete;
    expect(values).toEqual(["measurement"]);
    expect(el.value).toBe("measurement");
    radios[0].click();
    expect(values).toEqual(["measurement", "consumer"]);
  });
});

describe("voltgate-star", () => {
  it("schaltet per Klick, meldet {pressed} und hält den Klick von der Zeile fern", async () => {
    const el = await mount<VoltgateStar>("voltgate-star", (e) => (e.label = "Favorit: Wallbox"));
    const row = document.createElement("div");
    row.append(el);
    document.body.append(row);
    let rowClicks = 0;
    row.addEventListener("click", () => rowClicks++);
    const changes: boolean[] = [];
    el.addEventListener("voltgate-change", (e) =>
      changes.push((e as CustomEvent<{ pressed: boolean }>).detail.pressed),
    );
    const button = el.shadowRoot!.querySelector("button")!;
    expect(button.getAttribute("aria-label")).toBe("Favorit: Wallbox");
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(el.shadowRoot!.querySelector("svg")!.getAttribute("fill")).toBe("none");
    button.click();
    await el.updateComplete;
    expect(button.getAttribute("aria-pressed")).toBe("true");
    expect(el.hasAttribute("pressed")).toBe(true);
    expect(el.shadowRoot!.querySelector("svg")!.getAttribute("fill")).toBe("currentColor");
    button.click();
    expect(changes).toEqual([true, false]);
    expect(rowClicks).toBe(0);
  });

  it("mit `static` nur das Symbol in der gewünschten Größe", async () => {
    const el = await mount<VoltgateStar>("voltgate-star", (e) => {
      e.static = true;
      e.pressed = true;
      e.size = 15;
    });
    expect(el.shadowRoot!.querySelector("button")).toBeNull();
    const icon = el.shadowRoot!.querySelector("svg")!;
    expect(icon.getAttribute("width")).toBe("15");
    expect(icon.getAttribute("fill")).toBe("currentColor");
  });
});
