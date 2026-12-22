import type { SessionInfo, SiteNode, StrategyTarget } from "@voltgate/sdk/schema";
import { createViewContext, type ViewContextOptions } from "@voltgate/sdk/testing";
import type { ViewApiInit, ViewContext } from "@voltgate/sdk/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/consumer.js";
import "../src/views/storage.js";
import type { StrategyBatteryStorage } from "../src/views/storage.js";

const SITE = {
  version: 1,
  nodes: [
    { id: "netz", type: "grid", name: "Netz", parent: null, settings: {} },
    { id: "speicher", type: "storage", name: "Speicher", parent: "netz", settings: {} },
    { id: "wallbox", type: "consumer", name: "Wallbox", parent: "netz", settings: {} },
  ],
};

function target(type: "storage" | "consumer", config: StrategyTarget["config"]): StrategyTarget {
  const node = type === "storage" ? "speicher" : "wallbox";
  const base = { addon: "strategy-battery", strategy: "battery", node, type, enabled: true };
  return { ...base, config, schema: { fields: [] }, directive: null };
}

function context(
  api: (path: string, init?: ViewApiInit) => unknown,
  options: ViewContextOptions = {},
): ViewContext {
  return createViewContext({ addon: "strategy-battery", api, ...options });
}

const USER = {
  ...{ id: 2, name: "Jonas Keller", login: "jonas", role: "user" as const },
  passwordChange: false,
};

/** Sitzung eines Users mit den Freigaben `switchable` */
const userSession = (switchable: string[]): Partial<SessionInfo> => ({
  ...{ authenticated: true, scope: "read", user: USER, switchable },
});

const readonlyOf = (el: HTMLElement) =>
  el.shadowRoot?.querySelector<HTMLElement & { readonly: boolean }>("voltgate-strategy-target")
    ?.readonly;

async function summary(el: HTMLElement & { ctx: ViewContext }): Promise<string | undefined> {
  document.body.append(el);
  const find = () => el.shadowRoot?.querySelector("[data-testid=battery-summary]");
  await vi.waitFor(() => expect(find()?.textContent).not.toContain("summary.off"));
  return find()?.textContent?.trim();
}

afterEach(() => document.body.replaceChildren());

describe("strategy-battery: Views", () => {
  it("Speicher: halten mit Namen und Netzladen", async () => {
    const config = { holdWhile: ["wallbox"], priceLimit: 10, targetSoc: 80 };
    const el = document.createElement("strategy-battery-storage") as StrategyBatteryStorage;
    el.ctx = context((path) => (path === "/api/v1/site" ? SITE : target("storage", config)));
    el.storage = SITE.nodes[1] as SiteNode;
    expect(await summary(el)).toBe(
      'strategy-battery.summary.hold {"names":"Wallbox"} · strategy-battery.summary.charge {"limit":10,"target":80}',
    );
  });

  it("Verbraucher: Schwellen des Ladestands", async () => {
    const config = { onAboveSoc: 85, offBelowSoc: 40 };
    const el = document.createElement("strategy-battery-consumer") as HTMLElement & {
      ctx: ViewContext;
      consumer: unknown;
    };
    el.ctx = context((path) => (path === "/api/v1/site" ? SITE : target("consumer", config)));
    el.consumer = { id: "wallbox", kind: "charger" };
    expect(await summary(el)).toBe('strategy-battery.summary.soc {"on":85,"off":40}');
  });

  it("Verbraucher: zeigt die wirksame Ausschaltschwelle (mindestens 5 % Abstand)", async () => {
    for (const [config, text] of [
      [{ onAboveSoc: 80, offBelowSoc: 80 }, '{"on":80,"off":75}'],
      [{ onAboveSoc: 90, offBelowSoc: 60 }, '{"on":90,"off":60}'],
    ] as const) {
      const el = document.createElement("strategy-battery-consumer") as HTMLElement & {
        ctx: ViewContext;
        consumer: unknown;
      };
      el.ctx = context((path) => (path === "/api/v1/site" ? SITE : target("consumer", config)));
      el.consumer = { id: "wallbox", kind: "charger" };
      expect(await summary(el)).toBe(`strategy-battery.summary.soc ${text}`);
      el.remove();
    }
  });

  it("Speicher nur lesend ohne Freigabe, mit Freigabe bearbeitbar", async () => {
    const assets = [{ id: "speicher", function: "storage" as const, switchable: true }];
    const api = (path: string) => (path === "/api/v1/site" ? SITE : target("storage", {}));
    for (const [switchable, readonly] of [
      [[], true],
      [["speicher"], false],
    ] as const) {
      const el = document.createElement("strategy-battery-storage") as StrategyBatteryStorage;
      el.ctx = context(api, { session: userSession([...switchable]), assets });
      el.storage = SITE.nodes[1] as SiteNode;
      document.body.append(el);
      await vi.waitFor(() => expect(readonlyOf(el)).toBe(readonly));
      el.remove();
    }
  });
});
