import { html } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import "../src/index.js";
import { VIEW_ICON_NAMES } from "@voltgate/sdk/schema";
import { ICON_NAMES, iconShapes, LEGACY_VIEW_ICONS } from "../src/icons.js";
import { setUiTexts, uiTexts } from "../src/texts.js";
import type { VoltgateAvatar } from "../src/voltgate-avatar.js";
import type { VoltgateBadge } from "../src/voltgate-badge.js";
import type { VoltgateButton } from "../src/voltgate-button.js";
import type { VoltgateDeviceRow } from "../src/voltgate-device-row.js";
import type { VoltgateDialog } from "../src/voltgate-dialog.js";
import type { VoltgateKpi } from "../src/voltgate-kpi.js";
import { chartConfig, translucent } from "../src/voltgate-chart.js";
import type { VoltgateChip } from "../src/voltgate-chip.js";
import type { VoltgateSearch } from "../src/voltgate-search.js";
import type { VoltgateIcon } from "../src/voltgate-icon.js";
import type { VoltgateModeSwitch } from "../src/voltgate-mode-switch.js";
import type { VoltgatePageHeader } from "../src/voltgate-page-header.js";
import type { VoltgateSortableList } from "../src/voltgate-sortable-list.js";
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

  it("lässt im Ton nur Token-Namen zu", async () => {
    const el = await mount<VoltgateKpi>("voltgate-kpi", (e) => (e.tone = "pv; color: red"));
    expect(el.shadowRoot!.querySelector(".icon")!.getAttribute("style")).toContain(
      "var(--voltgate-color-primary)",
    );
  });
});

describe("voltgate-device-row", () => {
  it("zeigt Name, Status, Leistung, Farbe der Funktion und den Slot control", async () => {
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
    expect(options.scales).toEqual({ pct: { auto: false, range: [0, 100] } });
    expect(options.series[1]).toMatchObject({ fill: "#c98a0038" });
    expect(options.series[2]).toMatchObject({ scale: "pct", dash: [5, 4] });
    expect(options.series[2]?.fill).toBeUndefined();
    const pct = options.axes![2];
    expect(pct).toMatchObject({ scale: "pct", side: 1 });
    const values = pct.values as (u: unknown, splits: number[]) => string[];
    expect(values(undefined, [0, 100])).toEqual(["0 %", "100 %"]);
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
