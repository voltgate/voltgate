// Vorschau der Strategien: wann gerechnet wird, welche Antwort zählt und was ein Fehler übrig lässt
import type { AssetOutlook, ControlSummary, OutlookPreviewBody } from "@voltgate/sdk/schema";
import { html, LitElement } from "lit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PreviewController } from "../src/pages/devices/preview-controller.js";
import { assetOutlook } from "./device-fixtures.js";
import { ApiFailure, coreError, fakeCore, type FakeCore } from "./fake-core.js";

const DEBOUNCE = 400;
const OUTLOOK = "/api/v1/assets/boiler/outlook";
const PREVIEW = `${OUTLOOK}/preview`;
const EMPTY: OutlookPreviewBody = { targets: {} };
const draft = (limit: number): OutlookPreviewBody => ({
  targets: { "tariff/main": { enabled: true, config: { limit } } },
});

class Host extends LitElement {
  readonly preview = new PreviewController(this);
  override render() {
    return html``;
  }
}
customElements.define("test-preview-host", Host);

let core: FakeCore;
let host: Host;

const advance = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
const summary = (ts: number) => ({ ts }) as ControlSummary;
const withPower = (power: number) => assetOutlook("boiler", { power });

beforeEach(async () => {
  vi.useFakeTimers();
  core = fakeCore({ [`POST ${PREVIEW}`]: withPower(1), [`GET ${OUTLOOK}`]: withPower(2) });
  host = new Host();
  document.body.append(host);
  await advance();
});
afterEach(() => {
  core.restore();
  vi.useRealTimers();
});

/** Gerät mit Recht öffnen und das Protokoll leeren */
async function attached(): Promise<PreviewController> {
  host.preview.attach("boiler", true);
  await advance();
  core.clear();
  return host.preview;
}

describe("PreviewController: Entwurf", () => {
  it("rechnet erst nach 400 ms Ruhe und fasst mehrere Änderungen zusammen", async () => {
    const preview = await attached();
    preview.request(draft(1));
    await advance(DEBOUNCE - 1);
    preview.request(draft(2));
    await advance(DEBOUNCE - 1);
    expect(core.calls).toEqual([]);
    await advance(1);
    expect(core.calls).toEqual([{ method: "POST", path: PREVIEW, body: draft(2) }]);
    expect(preview.drafted).toBe(true);
  });

  it("holt nach dem Speichern auch den gespeicherten Stand", async () => {
    const preview = await attached();
    preview.request(draft(1), true);
    await advance(DEBOUNCE);
    expect(core.calls.map((call) => call.body)).toEqual([EMPTY, draft(1)]);
  });

  it("ein anderes Gerät vergisst den Entwurf samt geplanter Rechnung", async () => {
    const preview = await attached();
    core.answer("POST /api/v1/assets/heater/outlook/preview", assetOutlook("heater"));
    preview.request(draft(1));
    preview.attach("heater", true);
    expect(preview.saved).toBeNull();
    await advance(DEBOUNCE);
    expect(core.calls).toEqual([
      { method: "POST", path: "/api/v1/assets/heater/outlook/preview", body: EMPTY },
    ]);
    expect(preview.drafted).toBe(false);
    expect(preview.current?.asset).toBe("heater");
  });
});

describe("PreviewController: Rechte", () => {
  it("rechnet mit Recht über POST; dasselbe Gerät lädt nicht noch einmal", async () => {
    host.preview.attach("boiler", true);
    host.preview.attach("boiler", true);
    await advance();
    expect(core.calls).toEqual([{ method: "POST", path: PREVIEW, body: EMPTY }]);
    expect(host.preview.saved?.power).toBe(1);
  });

  it("liest ohne Recht nur den Ausblick", async () => {
    host.preview.attach("boiler", false);
    await advance();
    expect(core.calls).toEqual([{ method: "GET", path: OUTLOOK }]);
    expect(host.preview.current?.power).toBe(2);
  });
});

describe("PreviewController: Antworten", () => {
  it("nur die Antwort der letzten Anfrage zählt", async () => {
    const preview = await attached();
    const pending: ((outlook: AssetOutlook) => void)[] = [];
    core.answer(`POST ${PREVIEW}`, () => new Promise((resolve) => pending.push(resolve)));
    preview.request(draft(1));
    await advance(DEBOUNCE);
    preview.request(draft(2));
    await advance(DEBOUNCE);
    pending[1](withPower(200));
    await advance();
    expect(preview.loading).toBe(false);
    pending[0](withPower(100));
    await advance();
    expect(preview.current?.power).toBe(200);
  });

  it("bei einem Fehler bleibt der letzte Stand, die nächste Antwort löscht die Meldung", async () => {
    const preview = await attached();
    core.answer(`POST ${PREVIEW}`, new ApiFailure(504, "rpc-timeout"));
    preview.request(draft(1));
    await advance(DEBOUNCE);
    expect(preview.error).toBe(coreError("rpc-timeout"));
    expect(preview.loading).toBe(false);
    expect(preview.current?.power).toBe(1);
    core.answer(`POST ${PREVIEW}`, withPower(3));
    preview.request(draft(2));
    await advance(DEBOUNCE);
    expect(preview.error).toBe("");
    expect(preview.current?.power).toBe(3);
  });
});

describe("PreviewController: neuer Regelzyklus", () => {
  it("lädt erst neu, wenn `control` 60 s weiter ist", async () => {
    await attached();
    for (const ts of [1_000, 60_999]) core.emit("control", summary(ts));
    await advance();
    expect(core.calls).toEqual([]);
    core.emit("control", summary(61_000));
    await advance();
    expect(core.calls).toHaveLength(1);
    core.emit("control", summary(62_000));
    await advance();
    expect(core.calls).toHaveLength(1);
  });

  it("vor dem ersten Zyklus und ohne Gerät passiert nichts", async () => {
    core.emit("control", summary(1_000));
    core.emit("control", summary(100_000));
    await attached();
    core.emit("control", null);
    await advance();
    expect(core.calls).toEqual([]);
  });
});
