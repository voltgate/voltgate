import type { ConsumerStatus, StrategyTarget } from "@voltgate/sdk/schema";
import type { ViewApiInit, ViewContext } from "@voltgate/sdk/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../src/views/actions.js";
import type { StrategyPlanActions } from "../src/views/actions.js";
import type { PlanStatus } from "../src/strategy.js";

const SLOT = Date.parse("2026-01-11T02:15:00+01:00");

const TARGET: StrategyTarget = {
  ...{ addon: "strategy-plan", strategy: "plan", node: "wallbox", type: "consumer" },
  enabled: true,
  config: { energyKwh: 20, deadline: "07:00" },
  schema: { fields: [] },
  directive: null,
};

const PLAN: PlanStatus = {
  ...{ node: "wallbox", timezone: "Europe/Berlin", deadline: SLOT + 5 * 3_600_000 },
  ...{ active: true, closed: false, energyWh: 20_000, deliveredWh: 0, powerW: 11_040 },
  ...{ pvWh: 12_000, gridWh: 8000, slots: [{ start: SLOT, end: SLOT + 900_000, price: 10 }] },
};

function context(api: (path: string, init?: ViewApiInit) => unknown): ViewContext {
  return {
    addon: { id: "strategy-plan", settings: {} },
    subscribe: () => () => undefined,
    api: async <T>(path: string, init?: ViewApiInit) => (await api(path, init)) as T,
    navigate: () => undefined,
    t: (key, params) => (params ? `${key} ${JSON.stringify(params)}` : key),
    locale: () => "de",
    theme: () => "light",
    timezone: () => "Europe/Berlin",
    houseName: () => null,
    onEnvChange: () => () => undefined,
  };
}

async function mount(plan: PlanStatus | null, kind: ConsumerStatus["kind"] = "charger") {
  const api = vi.fn((path: string) => {
    if (path === "/api/v1/site") return { version: 1, nodes: [] };
    if (path === "plan/wallbox") return { plan };
    return TARGET;
  });
  const el = document.createElement("strategy-plan-actions") as StrategyPlanActions;
  el.ctx = context(api);
  el.consumer = { id: "wallbox", kind } as ConsumerStatus;
  document.body.append(el);
  return el;
}

const summary = (el: StrategyPlanActions) =>
  el.renderRoot.querySelector("[data-testid=plan-summary]")?.textContent?.trim();

afterEach(() => document.body.replaceChildren());

describe("strategy-plan: Slot consumer.actions", () => {
  it("zeigt Ziel, erwartete PV- und Netzenergie und den Beginn im Netz", async () => {
    const el = await mount(PLAN);
    await vi.waitFor(() => expect(summary(el)).toContain("expected"));
    expect(summary(el)).toBe(
      'strategy-plan.summary.plan {"energy":"20","deadline":"07:00"} · ' +
        'strategy-plan.summary.expected {"pv":"12","grid":"8"} strategy-plan.summary.gridFrom {"time":"02:15"}',
    );
  });

  it("nennt fehlende Ladeleistung und wartende Pläne", async () => {
    const noPower = await mount({ ...PLAN, powerW: null });
    await vi.waitFor(() => expect(summary(noPower)).toContain("noPower"));
    document.body.replaceChildren();
    const waiting = await mount({ ...PLAN, active: false });
    await vi.waitFor(() => expect(summary(waiting)).toContain("waiting"));
  });

  it("zeigt nichts für reine Messung", async () => {
    const el = await mount(PLAN, "meter");
    await el.updateComplete;
    expect(el.renderRoot.querySelector("voltgate-strategy-target")).toBeNull();
  });
});
