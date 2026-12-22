import type {
  DeviceIdentity,
  DeviceInfo,
  DeviceTestResult,
  DeviceTypeInfo,
  HouseInfo,
  SystemInfo,
} from "@voltgate/sdk/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Kennung der Verbindung (→ ADR-009) in Karte und Formular, ohne Core: `api` antwortet aus dem Test
interface Calls {
  list: { path: string; method?: string; body?: unknown }[];
  test?: DeviceTestResult;
}
const calls = vi.hoisted((): Calls => ({ list: [] }));
vi.mock("../src/api.js", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  api: (path: string, init: { method?: string; body?: unknown } = {}) => {
    calls.list.push({ path, ...init });
    if (path === "/api/v1/addons") return Promise.resolve({ addons: [] });
    if (path.endsWith("/config")) return Promise.resolve({ schema: { fields: [] }, values: {} });
    if (path === "/api/v1/devices/test") return Promise.resolve(calls.test);
    if (init.method === "PUT") return Promise.resolve(device());
    return Promise.resolve({});
  },
}));

await import("@voltgate/ui");
await import("../src/pages/devices/connection-card.js");
await import("../src/pages/devices/connection-form.js");
const { store, t } = await import("../src/store.js");
type ConnectionCard = import("../src/pages/devices/connection-card.js").ConnectionCard;
type ConnectionForm = import("../src/pages/devices/connection-form.js").ConnectionForm;

const TYPE: DeviceTypeInfo = {
  ...{ addon: "simulator", type: "sim-switch", name: "simulator.type.switch", provides: [] },
  ...{ config: { fields: [] }, addonEnabled: true },
};
const HOUSE = { rooms: [], floors: [], circuits: [] } as unknown as HouseInfo;

function device(identity: DeviceIdentity | null = null): DeviceInfo {
  return {
    ...{ id: "plug", addon: "simulator", type: "sim-switch", name: "Steckdose", enabled: true },
    ...{ created: 0, provides: ["switch@1"], model: null, identity },
    status: { state: "ok", message: null },
  };
}

function session(scope: "admin" | "read"): void {
  store.info = { session: { scope } } as unknown as SystemInfo;
}

async function mount<T extends HTMLElement & { updateComplete: Promise<boolean> }>(
  tag: string,
  props: object,
): Promise<T> {
  const element = document.createElement(tag) as T;
  Object.assign(element, props);
  document.body.append(element);
  await element.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  await element.updateComplete;
  return element;
}

const card = (identity: DeviceIdentity | null) =>
  mount<ConnectionCard>("voltgate-connection-card", {
    ...{ device: device(identity), asset: { id: "plug", device: "plug" }, assets: [] },
    ...{ house: HOUSE, types: [TYPE] },
  });

const text = (element: Element) => element.shadowRoot!.textContent ?? "";
const find = (element: Element, id: string) =>
  element.shadowRoot!.querySelector(`[data-testid="${id}"]`);

beforeEach(() => {
  calls.list = [];
  session("admin");
});
afterEach(() => document.body.replaceChildren());

describe("voltgate-connection-card: Kennung", () => {
  it("bestätigt: Zeile ohne Zusatz, kein Hinweis", async () => {
    const element = await card({ value: "SN-1", confirmed: true, mismatch: null });
    expect(text(element)).toContain(t("shell.devices.connection.identity"));
    expect(text(element)).toContain("SN-1");
    expect(text(element)).not.toContain(
      t("shell.devices.connection.identityProvisional", { identity: "SN-1" }),
    );
    expect(find(element, "identity-provisional")).toBeNull();
    expect(find(element, "identity-mismatch")).toBeNull();
  });

  it("vorläufig: Zusatz und für den Admin „Verbindung testen“, das den Editor öffnet", async () => {
    const element = await card({ value: "SN-1", confirmed: false, mismatch: null });
    const provisional = t("shell.devices.connection.identityProvisional", { identity: "SN-1" });
    expect(text(element)).toContain(provisional);
    const note = find(element, "identity-provisional")!;
    note.querySelector("voltgate-button")!.dispatchEvent(new Event("click"));
    await element.updateComplete;
    expect(element.dialog).toBe("edit");
  });

  it("vorläufig ohne Admin: nur der Zusatz", async () => {
    session("read");
    const element = await card({ value: "SN-1", confirmed: false, mismatch: null });
    expect(find(element, "identity-provisional")).toBeNull();
  });

  it("Abweichung: Warnung mit beiden Kennungen, auch ohne Admin", async () => {
    session("read");
    const element = await card({ value: "SN-1", confirmed: true, mismatch: "SN-2" });
    const warning = find(element, "identity-mismatch")!;
    expect(warning.textContent).toContain(
      t("shell.devices.connection.identityMismatch", { expected: "SN-1", reported: "SN-2" }),
    );
  });

  it("ohne Kennung: keine Zeile", async () => {
    const element = await card(null);
    expect(text(element)).not.toContain(t("shell.devices.connection.identity"));
  });
});

describe("voltgate-connection-form: Kennung im Test", () => {
  const form = (identity: DeviceIdentity | null) =>
    mount<ConnectionForm>("voltgate-connection-form", {
      ...{ type: TYPE, device: device(identity), assets: [], name: "Steckdose" },
    });

  async function runTest(element: ConnectionForm, result: DeviceTestResult): Promise<void> {
    calls.test = result;
    const button = [...element.shadowRoot!.querySelectorAll("voltgate-button")].find(
      (each) => each.textContent?.trim() === t("shell.devices.test"),
    )!;
    button.dispatchEvent(new Event("click"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await element.updateComplete;
  }

  const OK: DeviceTestResult = { ok: true, message: { key: "core.test.ok" }, identity: "SN-2" };

  it("zeigt die gemeldete Kennung und den Wechsel gegenüber der gespeicherten", async () => {
    const element = await form({ value: "SN-1", confirmed: true, mismatch: null });
    await runTest(element, OK);
    const shown = find(element, "test-identity")!.textContent;
    expect(shown).toContain(t("shell.devices.testResult.identity", { identity: "SN-2" }));
    expect(shown).toContain(t("shell.devices.testResult.identityChanged", { stored: "SN-1" }));
  });

  it("gleiche Kennung: kein Hinweis auf einen Wechsel", async () => {
    const element = await form({ value: "SN-2", confirmed: false, mismatch: null });
    await runTest(element, OK);
    const shown = find(element, "test-identity")!.textContent;
    expect(shown).not.toContain(t("shell.devices.testResult.identityChanged", { stored: "SN-2" }));
  });

  it("Speichern nach dem Test sendet die Kennung", async () => {
    const element = await form(null);
    await runTest(element, OK);
    element.shadowRoot!.querySelector("form")!.dispatchEvent(new Event("submit"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const put = calls.list.find((call) => call.method === "PUT");
    expect(put).toMatchObject({ path: "/api/v1/devices/plug", body: { identity: "SN-2" } });
  });
});
