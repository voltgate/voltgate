import type { SettingsSchema } from "@voltgate/sdk/schema";
import { afterEach, describe, expect, it } from "vitest";
import "../src/index.js";
import { steppedValue } from "../src/form-controls.js";
import type { VoltgateForm } from "../src/voltgate-form.js";
import type { VoltgateToggle } from "../src/voltgate-toggle.js";

const SCHEMA: SettingsSchema = {
  groups: [{ id: "connection", label: "demo.group.connection" }],
  fields: [
    { type: "string", key: "name", label: "demo.name", required: true },
    { type: "number", key: "power", label: "demo.power", unit: "W", min: 0, max: 100, step: 10 },
    {
      type: "select",
      key: "mode",
      label: "demo.mode",
      default: "a",
      options: [
        { value: "a", label: "demo.mode.a" },
        { value: "b", label: "demo.mode.b" },
      ],
    },
    { type: "boolean", key: "cloud", label: "demo.cloud", group: "connection", default: false },
    {
      type: "secret",
      key: "token",
      label: "demo.token",
      group: "connection",
      required: true,
      visibleIf: { field: "cloud", equals: true },
    },
    {
      type: "host",
      key: "host",
      label: "demo.host",
      group: "connection",
      visibleIf: { field: "cloud", equals: false },
    },
    { type: "duration", key: "interval", label: "demo.interval", min: 5, advanced: true },
    { type: "list", key: "tags", label: "demo.tags", item: "number", advanced: true },
    { type: "deviceRef", key: "meter", label: "demo.meter", capability: "meter.power@1" },
  ],
};

async function mount(values: Record<string, unknown> = {}): Promise<VoltgateForm> {
  const form = document.createElement("voltgate-form") as VoltgateForm;
  form.schema = SCHEMA;
  form.values = { mode: "a", cloud: false, token: { set: false }, ...values };
  form.t = (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key);
  document.body.append(form);
  await form.updateComplete;
  return form;
}

function field(form: VoltgateForm, key: string): HTMLElement | null {
  return form.shadowRoot?.querySelector(`[data-key="${key}"]`) ?? null;
}

function control<T extends HTMLElement>(form: VoltgateForm, key: string): T {
  const element = form.shadowRoot?.querySelector<T>(`#field-${key}`);
  if (!element) throw new Error(`control ${key} missing`);
  return element;
}

async function type(form: VoltgateForm, key: string, text: string, event = "input"): Promise<void> {
  const element = control<HTMLInputElement>(form, key);
  element.value = text;
  element.dispatchEvent(new Event(event));
  await form.updateComplete;
}

afterEach(() => document.body.replaceChildren());

describe("voltgate-form", () => {
  it("rendert Gruppen, Einheit und „Erweitert“ eingeklappt", async () => {
    const form = await mount();
    const root = form.shadowRoot;
    expect(root?.querySelector("fieldset legend")?.textContent).toBe("demo.group.connection");
    expect(field(form, "power")?.querySelector(".unit")?.textContent).toBe("W");
    const details = root?.querySelector("details");
    expect(details?.open).toBe(false);
    expect(details?.querySelector('[data-key="interval"]')).not.toBeNull();
    expect(field(form, "meter")?.textContent).toContain("core.form.noDevices");
  });

  it("blendet Felder nach visibleIf ein und aus", async () => {
    const form = await mount();
    expect(field(form, "host")).not.toBeNull();
    expect(field(form, "token")).toBeNull();
    const cloud = control<VoltgateToggle>(form, "cloud");
    expect(cloud.tagName).toBe("VOLTGATE-TOGGLE");
    const changes: unknown[] = [];
    form.addEventListener("voltgate-change", (e) => changes.push((e as CustomEvent).detail));
    cloud.click();
    await form.updateComplete;
    expect(form.value.cloud).toBe(true);
    expect(changes).toEqual([{ key: "cloud", value: true }]);
    expect(field(form, "token")).not.toBeNull();
    expect(field(form, "host")).toBeNull();
  });

  it("readonly: alle Felder gesperrt, Eingaben ohne Wirkung und ohne voltgate-change", async () => {
    const form = await mount({ name: "Garage", power: 20 });
    form.readonly = true;
    await form.updateComplete;
    const changes: unknown[] = [];
    form.addEventListener("voltgate-change", (e) => changes.push((e as CustomEvent).detail));
    for (const key of ["name", "power", "mode", "host"])
      expect(control<HTMLInputElement>(form, key).disabled, key).toBe(true);
    expect(control<VoltgateToggle>(form, "cloud").disabled).toBe(true);
    await type(form, "power", "40");
    control<VoltgateToggle>(form, "cloud").click();
    await form.updateComplete;
    expect(form.value).toMatchObject({ name: "Garage", power: 20, cloud: false });
    expect(changes).toEqual([]);
    expect(form.hasAttribute("readonly")).toBe(true);
  });

  it("wandelt Eingaben in Werte des Schemas", async () => {
    const form = await mount();
    await type(form, "name", "Garage");
    await type(form, "power", "40");
    await type(form, "tags", "1\n\n 2 ", "change");
    const select = control<HTMLSelectElement>(form, "mode");
    select.value = "b";
    select.dispatchEvent(new Event("change"));
    expect(form.value).toMatchObject({ name: "Garage", power: 40, tags: [1, 2], mode: "b" });
    expect(form.value).not.toHaveProperty("token");
  });

  it("behält Eingaben bei neuen Objekten mit gleichem Inhalt, übernimmt geänderte Werte", async () => {
    const form = await mount({ power: 20 });
    await type(form, "power", "40");
    // Neu gerendert, z. B. nach einem Live-Ereignis: gleiche Werte, neue Objekte
    form.schema = structuredClone(SCHEMA);
    form.values = { mode: "a", cloud: false, token: { set: false }, power: 20 };
    await form.updateComplete;
    expect(form.value.power).toBe(40);
    expect(control<HTMLInputElement>(form, "power").value).toBe("40");
    // Werte haben sich wirklich geändert (z. B. gespeichert): sie gelten
    form.values = { ...form.values, power: 60 };
    await form.updateComplete;
    expect(form.value.power).toBe(60);
  });

  it("macht aus einer eingefügten URL im Host-Feld den Host", async () => {
    const form = await mount({ host: "192.168.178.103" });
    for (const url of ["http://192.168.178.103/", " HTTPS://tibber-bridge/data.json?x=1"]) {
      await type(form, "host", url);
      expect(control<HTMLInputElement>(form, "host").value).toBe(
        url.includes("tibber") ? "tibber-bridge" : "192.168.178.103",
      );
    }
    expect(form.value).toMatchObject({ host: "tibber-bridge" });
    await type(form, "host", "http:/");
    expect(form.value).toMatchObject({ host: "http:/" });
    await type(form, "host", "http://");
    expect(control<HTMLInputElement>(form, "host").value).toBe("");
    expect(form.value).toMatchObject({ host: null });
  });

  it("prüft wie der Core und zeigt übersetzte Fehler pro Feld", async () => {
    const form = await mount({ cloud: true });
    await type(form, "power", "45");
    expect(form.validate()).toBe(false);
    await form.updateComplete;
    expect(field(form, "name")?.querySelector(".error")?.textContent).toBe(
      "core.settings.error.required",
    );
    expect(field(form, "token")?.querySelector(".error")).not.toBeNull();
    expect(field(form, "power")?.querySelector(".error")?.textContent).toBe(
      'core.settings.error.step:{"step":10}',
    );
    await type(form, "name", "x");
    expect(field(form, "name")?.querySelector(".error")).toBeNull();
  });

  it("Werte ohne Feld im Schema machen das Formular nicht ungültig", async () => {
    const form = await mount({ name: "Boiler", timezone: "Europe/Berlin" });
    expect(form.validate()).toBe(true);
    expect(form.errors).toEqual({});
    expect(form.value).not.toHaveProperty("timezone");
  });

  it("öffnet „Erweitert“, wenn dort ein Fehler steht", async () => {
    const form = await mount();
    form.errors = { interval: { code: "min", params: { min: 5 } } };
    await form.updateComplete;
    expect(form.shadowRoot?.querySelector("details")?.open).toBe(true);
  });

  it("Secret: gespeichert bleibt unverändert, Eingabe ersetzt, Entfernen löscht", async () => {
    const form = await mount({ cloud: true, token: { set: true } });
    expect(form.value.token).toEqual({ set: true });
    expect(field(form, "token")?.textContent).toContain("core.form.secretSet");
    expect(form.validate()).toBe(false);
    expect(Object.keys(form.errors)).toEqual(["name"]);
    await type(form, "token", "neu");
    expect(form.value.token).toBe("neu");
    await type(form, "token", "");
    expect(form.value.token).toEqual({ set: true });
    field(form, "token")?.querySelector<HTMLButtonElement>("button.link")?.click();
    await form.updateComplete;
    expect(form.value.token).toBeNull();
    expect(field(form, "token")?.textContent).toContain("core.form.secretCleared");
  });

  it("bietet für deviceRef nur Geräte mit der Capability an", async () => {
    const form = await mount();
    form.devices = [
      { value: "meter-1", label: "Zähler 1", provides: ["meter.power@1"] },
      { value: "plug-1", label: "Steckdose", provides: ["switch@1"] },
    ];
    await form.updateComplete;
    const select = control<HTMLSelectElement>(form, "meter");
    const offered = [...select.options].map((option) => option.value);
    expect(offered).toEqual(["", "meter-1"]);
    select.value = "meter-1";
    select.dispatchEvent(new Event("change"));
    expect(form.value.meter).toBe("meter-1");
  });

  it("generate: leeres Feld bekommt einen Zufallswert, gesetzte bleiben, der Button erzeugt neu", async () => {
    const schema: SettingsSchema = {
      fields: [
        {
          type: "string",
          key: "topic",
          label: "demo.topic",
          required: true,
          generate: { prefix: "demo.topicPrefix", length: 10 },
        },
      ],
    };
    const form = document.createElement("voltgate-form") as VoltgateForm;
    form.schema = schema;
    form.t = (key) => (key === "demo.topicPrefix" ? "voltgate-haus-" : key);
    document.body.append(form);
    await form.updateComplete;

    const first = form.value.topic as string;
    expect(first).toMatch(/^voltgate-haus-[a-z0-9]{10}$/);
    expect(control<HTMLInputElement>(form, "topic").value).toBe(first);
    expect(form.validate()).toBe(true);

    const changes: unknown[] = [];
    form.addEventListener("voltgate-change", (event) =>
      changes.push((event as CustomEvent).detail),
    );
    const button = field(form, "topic")?.querySelector<HTMLButtonElement>("button.regenerate");
    expect(button?.getAttribute("aria-label")).toBe("core.form.generate");
    button?.click();
    await form.updateComplete;
    const second = form.value.topic as string;
    expect(second).toMatch(/^voltgate-haus-[a-z0-9]{10}$/);
    expect(second).not.toBe(first);
    expect(changes).toEqual([{ key: "topic", value: second }]);

    form.values = { topic: "mein-thema" };
    await form.updateComplete;
    expect(form.value.topic).toBe("mein-thema");
  });
});

describe("voltgate-form: Chips und kompakt", () => {
  afterEach(() => document.body.replaceChildren());

  const DAYS: SettingsSchema = {
    groups: [{ id: "repeat", label: "demo.group.repeat" }],
    fields: [
      {
        type: "number",
        key: "energy",
        label: "demo.energy",
        unit: "kWh",
        min: 0,
        max: 20,
        step: 0.5,
        default: 10,
      },
      { type: "number", key: "limit", label: "demo.limit", min: 5 },
      ...["mon", "tue", "wed"].map((key) => ({
        type: "boolean" as const,
        key,
        label: `demo.${key}`,
        group: "repeat",
        display: "chip" as const,
        default: false,
      })),
    ],
  };

  async function mountDays(attrs: { compact?: boolean; readonly?: boolean } = {}) {
    const form = document.createElement("voltgate-form") as VoltgateForm;
    form.schema = DAYS;
    form.values = { energy: 10, mon: true };
    form.t = (key, params) => (params ? `${key}:${JSON.stringify(params)}` : key);
    form.compact = attrs.compact ?? false;
    form.readonly = attrs.readonly ?? false;
    document.body.append(form);
    await form.updateComplete;
    return form;
  }

  it("aufeinanderfolgende Chips stehen in einer Zeile und schalten mit einem Klick", async () => {
    const form = await mountDays();
    const chips = form.shadowRoot!.querySelectorAll<HTMLButtonElement>(".chips button.chip");
    expect([...chips].map((chip) => chip.textContent?.trim())).toEqual([
      "demo.mon",
      "demo.tue",
      "demo.wed",
    ]);
    expect([...chips].map((chip) => chip.getAttribute("aria-pressed"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    expect(form.shadowRoot!.querySelectorAll("voltgate-toggle")).toHaveLength(0);
    chips[1].click();
    await form.updateComplete;
    expect(form.value).toMatchObject({ mon: true, tue: true });
  });

  it("kompakt: −/+ in Schritten und Grenzen, leeres Feld beginnt bei default bzw. min", async () => {
    const form = await mountDays({ compact: true });
    const steps = (key: string) =>
      field(form, key)!.querySelectorAll<HTMLButtonElement>("button.step");
    expect(steps("energy")[1].getAttribute("aria-label")).toBe(
      'core.form.increase:{"label":"demo.energy"}',
    );
    steps("energy")[1].click();
    await form.updateComplete;
    expect(form.value.energy).toBe(10.5);
    steps("limit")[0].click();
    await form.updateComplete;
    expect(form.value.limit).toBe(5);
  });

  it("nur lesen: Chips und −/+ gesperrt", async () => {
    const form = await mountDays({ compact: true, readonly: true });
    const buttons = form.shadowRoot!.querySelectorAll<HTMLButtonElement>(
      "button.chip, button.step",
    );
    expect(buttons.length).toBe(7);
    expect([...buttons].every((button) => button.disabled)).toBe(true);
  });
});

describe("voltgate-form: Mehrfachauswahl von Knoten", () => {
  const NAMES = ["Pumpe", "Trockner", "Wallbox"];
  const HOLD: SettingsSchema = {
    fields: [
      { type: "nodeRef", key: "hold", label: "demo.hold", nodeType: "consumer", multiple: true },
    ],
  };

  async function mountHold(hold: string[], props: Partial<VoltgateForm> = {}) {
    const form = document.createElement("voltgate-form") as VoltgateForm;
    const nodes = NAMES.map((label) => ({ value: label.toLowerCase(), label, type: "consumer" }));
    Object.assign(form, {
      ...{ schema: HOLD, values: { hold } },
      nodes: [...nodes, { value: "akku", label: "Akku", type: "storage" }],
      t: (key: string, params?: object) => (params ? `${key}:${JSON.stringify(params)}` : key),
      ...props,
    });
    document.body.append(form);
    await form.updateComplete;
    const select = form.shadowRoot!.querySelector("voltgate-multi-select");
    const root = select?.shadowRoot;
    const menu = root?.querySelector("voltgate-more-menu")?.shadowRoot;
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    const press = async (element: HTMLElement | null | undefined) => {
      element!.click();
      await settle();
    };
    await settle();
    return {
      ...{ form, root, menu, press, settle },
      more: () => menu?.querySelector<HTMLElement>(".more") ?? null,
      pills: () => [...(root?.querySelectorAll<HTMLButtonElement>("button.chip") ?? [])],
      entries: () => [...(menu?.querySelectorAll<HTMLElement>(".entry") ?? [])],
    };
  }
  const texts = (elements: HTMLElement[]) => elements.map((each) => each.textContent?.trim());

  it("zeigt nur die gewählten als Pills, die übrigen Verbraucher im Menü", async () => {
    const { form, pills, more, entries, press } = await mountHold(["wallbox"]);
    const changes: unknown[] = [];
    form.addEventListener("voltgate-change", (e) => changes.push((e as CustomEvent).detail));
    expect(texts(pills())).toEqual(["Wallbox"]);
    expect(field(form, "hold")?.querySelector("label")).toBeNull();
    expect(more()?.textContent).toContain('core.form.more:{"count":2}');
    await press(more());
    expect(texts(entries())).toEqual(["Pumpe", "Trockner"]);
    await press(entries()[0]);
    // Pills in der Reihenfolge der Knoten, das Menü bleibt offen
    expect(texts(pills())).toEqual(["Pumpe", "Wallbox"]);
    expect(texts(entries())).toEqual(["Trockner"]);
    expect(more()?.textContent).toContain('core.form.moreOne:{"count":1}');
    await press(entries()[0]);
    expect(more()).toBeNull();
    expect(form.value.hold).toEqual(["wallbox", "pumpe", "trockner"]);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toEqual({ key: "hold", value: ["wallbox", "pumpe"] });
  });

  it("ein Klick auf die Pill entfernt sie, der Fokus geht zum Menü", async () => {
    const { form, root, menu, pills, more, press } = await mountHold(["wallbox"]);
    pills()[0].focus();
    await press(pills()[0]);
    expect(form.value.hold).toEqual([]);
    expect(root?.querySelector(".empty")?.textContent).toBe("core.form.none");
    expect(menu?.activeElement).toBe(more());
  });

  it("Esc schließt nur das Menü: das Ereignis gilt als behandelt", async () => {
    const { more, entries, press, settle } = await mountHold([]);
    const escape = () => new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    await press(more());
    const first = escape();
    document.dispatchEvent(first);
    await settle();
    expect(first.defaultPrevented).toBe(true);
    expect(entries()).toEqual([]);
    const second = escape();
    document.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);
  });

  it("nur lesen: Pills gesperrt, kein Menü; ohne passende Knoten steht der Hinweis", async () => {
    const locked = await mountHold(["wallbox"], { readonly: true });
    expect(locked.pills()[0].disabled).toBe(true);
    expect(locked.menu).toBeUndefined();
    const empty = await mountHold([], { nodes: [] });
    expect(empty.root).toBeUndefined();
    expect(field(empty.form, "hold")?.textContent).toContain("core.form.noNodes");
    expect(field(empty.form, "hold")?.querySelector("label")?.textContent).toBe("demo.hold");
  });
});

describe("steppedValue", () => {
  it("rundet auf das Raster und bleibt in den Grenzen", () => {
    const field = { min: 0, max: 1, step: 0.1 };
    expect(steppedValue(0.2, 1, field)).toBe(0.3);
    expect(steppedValue(1, 1, field)).toBe(1);
    expect(steppedValue(0, -1, field)).toBe(0);
    expect(steppedValue(null, 1, { default: 7 })).toBe(7);
    expect(steppedValue(null, -1, {})).toBe(0);
    expect(steppedValue(4, 1, {})).toBe(5);
  });
});
