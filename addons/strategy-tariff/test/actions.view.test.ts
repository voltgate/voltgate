import type { ConsumerStatus, SessionInfo, StrategyTarget } from "@voltgate/sdk/schema";
import { renderView, type ApiResponder, type ViewContextOptions } from "@voltgate/sdk/testing";
import { afterEach, describe, expect, it } from "vitest";
import "../src/views/actions.js";
import type { StrategyTariffActions } from "../src/views/actions.js";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 10, 11);

const TARGET: StrategyTarget = {
  ...{ addon: "strategy-tariff", strategy: "tariff", node: "heizstab", type: "consumer" },
  enabled: true,
  config: { priceLimit: 15, dailyHours: 2, deadline: "18:00", standbyPower: 50 },
  schema: { fields: [] },
  directive: null,
};

const PLAN = {
  node: "heizstab",
  timezone: "Europe/Berlin",
  window: { start: T0 - 12 * HOUR, end: T0 + 6 * HOUR },
  runtimeMs: HOUR / 2,
  requiredMs: 2 * HOUR,
  slots: [{ start: T0 + HOUR, end: T0 + HOUR + 900_000, price: 5 }],
};

const consumer = (kind: ConsumerStatus["kind"]) => ({ id: "heizstab", kind }) as ConsumerStatus;

function render(kind: ConsumerStatus["kind"], api: ApiResponder, options: ViewContextOptions = {}) {
  const props = { consumer: consumer(kind) };
  return renderView<StrategyTariffActions>("strategy-tariff-actions", props, {
    ...{ addon: "strategy-tariff", api },
    ...options,
  });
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

afterEach(() => document.body.replaceChildren());

describe("strategy-tariff: Slot consumer.actions", () => {
  it("zeigt Kurzinfo und Stand der Sollzeiten", async () => {
    const view = await render("switch", (path) => {
      if (path === "/api/v1/site") return { version: 1, nodes: [] };
      if (path === "plan/heizstab") return { plan: PLAN };
      return TARGET;
    });
    await view.waitFor(() => view.query("[data-testid=tariff-plan]"));
    expect(view.text("tariff-summary")).toBe(
      'strategy-tariff.summary.price {"limit":"15"} · strategy-tariff.summary.hours {"hours":"2","deadline":"18:00"}',
    );
    expect(view.text("tariff-plan")).toContain(
      'strategy-tariff.summary.progress {"done":"0,5","required":"2"}',
    );
    expect(view.text("tariff-plan")).toContain('strategy-tariff.summary.next {"time":"13:00"}');
    expect(view.ctx.calls.map((call) => call.path)).toContain("plan/heizstab");
  });

  it("Formular nur lesend ohne Freigabe, bearbeitbar mit Freigabe", async () => {
    const assets = [{ id: "heizstab", function: "consumer" as const, switchable: true }];
    const api: ApiResponder = (path) =>
      path === "/api/v1/site"
        ? { version: 1, nodes: [] }
        : path === "plan/heizstab"
          ? { plan: null }
          : TARGET;
    const without = await render("switch", api, { session: userSession([]), assets });
    await without.waitFor(() => readonlyOf(without.el) === true);
    without.remove();
    const granted = await render("switch", api, { session: userSession(["heizstab"]), assets });
    await granted.waitFor(() => readonlyOf(granted.el) === false);
  });

  it("zeigt nichts für reine Messung", async () => {
    const view = await render("meter", () => TARGET);
    expect(view.query("voltgate-strategy-target")).toBeNull();
  });
});
