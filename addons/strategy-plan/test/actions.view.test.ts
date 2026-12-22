import type { ConsumerStatus, SessionInfo, StrategyTarget } from "@voltgate/sdk/schema";
import { createViewContext, type ViewContextOptions } from "@voltgate/sdk/testing";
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
  estimated: false,
  ...{ pvWh: 12_000, gridWh: 8000, slots: [{ start: SLOT, end: SLOT + 900_000, price: 10 }] },
};

function context(
  api: (path: string, init?: ViewApiInit) => unknown,
  options: ViewContextOptions = {},
): ViewContext {
  return createViewContext({ addon: "strategy-plan", api, ...options });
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

async function mount(
  plan: PlanStatus | null,
  kind: ConsumerStatus["kind"] = "charger",
  options: ViewContextOptions = {},
) {
  const api = vi.fn((path: string) => {
    if (path === "/api/v1/site") return { version: 1, nodes: [] };
    if (path === "plan/wallbox") return { plan };
    return TARGET;
  });
  const el = document.createElement("strategy-plan-actions") as StrategyPlanActions;
  el.ctx = context(api, options);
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

  it("nennt die Schätzung ohne Messung nur bei estimated, auch wenn das Ziel erreicht ist", async () => {
    const estimated = await mount({ ...PLAN, estimated: true });
    await vi.waitFor(() => expect(summary(estimated)).toContain("expected"));
    expect(summary(estimated)).toMatch(
      /gridFrom \{"time":"02:15"\} · strategy-plan\.summary\.estimated$/,
    );
    document.body.replaceChildren();
    const done = await mount({ ...PLAN, estimated: true, deliveredWh: 20_000 });
    await vi.waitFor(() => expect(summary(done)).toContain("done"));
    expect(summary(done)).toContain("strategy-plan.summary.done · strategy-plan.summary.estimated");
    document.body.replaceChildren();
    const measured = await mount({ ...PLAN, deliveredWh: 20_000 });
    await vi.waitFor(() => expect(summary(measured)).toContain("done"));
    expect(summary(measured)).not.toContain("estimated");
  });

  it("Formular nur lesend ohne Freigabe; der Admin auch ohne „Schalten erlauben“", async () => {
    const allowed = [{ id: "wallbox", function: "consumer" as const, switchable: true }];
    const without = await mount(PLAN, "charger", { session: userSession([]), assets: allowed });
    await vi.waitFor(() => expect(readonlyOf(without)).toBe(true));
    document.body.replaceChildren();
    const granted = await mount(PLAN, "charger", {
      ...{ session: userSession(["wallbox"]), assets: allowed },
    });
    await vi.waitFor(() => expect(readonlyOf(granted)).toBe(false));
    document.body.replaceChildren();
    const locked = [{ ...allowed[0], switchable: false }];
    const admin = await mount(PLAN, "charger", { assets: locked });
    await vi.waitFor(() => expect(readonlyOf(admin)).toBe(false));
  });

  it("zeigt nichts für reine Messung", async () => {
    const el = await mount(PLAN, "meter");
    await el.updateComplete;
    expect(el.renderRoot.querySelector("voltgate-strategy-target")).toBeNull();
  });
});
