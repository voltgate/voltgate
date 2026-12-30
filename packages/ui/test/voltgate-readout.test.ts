import { afterEach, describe, expect, it } from "vitest";
import {
  READOUT_WIDTH,
  readoutText,
  type Readout,
  type VoltgateReadout,
} from "../src/voltgate-readout.js";

const READOUT: Readout = {
  title: "11:10 Uhr",
  rows: [
    { label: "PV", value: "3,9 kW", color: "pv", mark: "line" },
    { label: "Batterie", value: "49 %", color: "battery", mark: "dash" },
    { label: "Netzbezug", value: "0 Wh" },
  ],
};

async function mount(props: Partial<VoltgateReadout>) {
  const el = document.createElement("voltgate-readout") as VoltgateReadout;
  Object.assign(el, { readout: READOUT, x: 100, width: 600 }, props);
  document.body.append(el);
  await el.updateComplete;
  return el;
}

const card = (el: VoltgateReadout) => el.shadowRoot!.querySelector<HTMLElement>(".card")!;
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim();

afterEach(() => document.body.replaceChildren());

describe("voltgate-readout", () => {
  it("Titel und Zeilen; Farbe nur an der Markierung", async () => {
    const el = await mount({});
    expect(text(card(el).querySelector(".title"))).toBe("11:10 Uhr");
    const rows = [...card(el).querySelectorAll(".row")];
    expect(rows.map(text)).toEqual(["PV3,9 kW", "Batterie49 %", "Netzbezug0 Wh"]);
    const marks = rows.map((row) => row.querySelector<HTMLElement>(".mark"));
    expect(marks[0]?.className).toBe("mark line");
    expect(marks[0]?.style.getPropertyValue("--mark")).toBe("var(--voltgate-color-pv)");
    expect(marks[1]?.className).toBe("mark dash");
    expect(marks[2]).toBeNull();
  });

  it("Hinweis statt Zeilen; ohne Inhalt keine Karte", async () => {
    const el = await mount({ readout: { title: "03:00 Uhr", rows: [], note: "Keine Werte" } });
    expect(text(card(el).querySelector(".note"))).toBe("Keine Werte");
    expect(card(el).querySelectorAll(".row")).toHaveLength(0);
    el.readout = null;
    await el.updateComplete;
    expect(card(el)).toBeNull();
  });

  it.each([
    ["rechts neben dem Zeiger", { x: 100 }, 112],
    ["links, wenn rechts kein Platz ist", { x: 500 }, 500 - 12 - READOUT_WIDTH],
    ["links vom Beginn des Zeitraums", { x: 500, start: 300 }, 300 - 12 - READOUT_WIDTH],
    ["ohne Platz auf beiden Seiten am rechten Rand", { x: 590, start: 50 }, 600 - READOUT_WIDTH],
    ["schmale Fläche: nie über den linken Rand", { x: 60, width: 150 }, 0],
  ])("%s", async (_name, props, left) => {
    expect(card(await mount(props)).style.left).toBe(`${left}px`);
  });

  it("die Marke „box“ übernimmt keine Stile der Karte", async () => {
    const rows = [{ label: "PV", value: "2,2 kWh", color: "pv", mark: "box" as const }];
    const mark = card(await mount({ readout: { title: "Mo.", rows } })).querySelector(".mark")!;
    expect(getComputedStyle(mark).position).not.toBe("absolute");
  });

  it("Hinweis ohne Auswahl, Platz für zwei Werte je Zeile", async () => {
    const el = await mount({ readout: null, hint: "Wischen zeigt Werte", reserve: 5 });
    const frame = el.shadowRoot!.querySelector<HTMLElement>(".frame")!;
    expect(text(frame)).toBe("Wischen zeigt Werte");
    expect(frame.style.getPropertyValue("--lines")).toBe("3");
    el.readout = READOUT;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".hint")).toBeNull();
    expect(card(el)).not.toBeNull();
    expect(frame.style.getPropertyValue("--lines")).toBe("3");
  });

  it("readoutText: ein Satz für Screenreader", () => {
    expect(readoutText(READOUT)).toBe("11:10 Uhr, PV 3,9 kW, Batterie 49 %, Netzbezug 0 Wh");
    expect(readoutText({ title: "03:00 Uhr", rows: [], note: "Keine Werte" })).toBe(
      "03:00 Uhr, Keine Werte",
    );
    expect(readoutText(null)).toBe("");
  });
});
