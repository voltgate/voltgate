// /api/v1/strategies: Strategien aktiver Addons mit Reihenfolge, Config pro Zielknoten
import {
  ErrorResponse,
  StrategyList,
  StrategyOrderBody,
  StrategyParams,
  StrategyTarget,
  StrategyTargetBody,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import { readTarget, saveTarget } from "../../control/strategy-targets.js";
import { grantParam } from "../plugins/auth.js";
import type { App } from "../types.js";

const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  422: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
};
const READ = { scope: "read" } as const;
const ADMIN = { scope: "admin" } as const;
const TARGET_PATH = "/api/v1/strategies/:addon/:id/targets/:node";

export function strategyRoutes(app: App, ctx: CoreContext): void {
  const list = () => ({ strategies: ctx.strategies.list(ctx.site.get().nodes) });
  const listSchema = { tags: ["strategies"], response: { 200: StrategyList, ...errors } };
  app.get("/api/v1/strategies", { config: READ, schema: listSchema }, async () => list());
  const orderSchema = { ...listSchema, body: StrategyOrderBody };
  app.put("/api/v1/strategies/order", { config: ADMIN, schema: orderSchema }, async (request) => {
    ctx.strategies.setOrder(request.body.order);
    return list();
  });
  targetRoutes(app, ctx);
}

/** Lesen mit `read` (Kurzinfo in den Views), Speichern mit `admin` */
function targetRoutes(app: App, ctx: CoreContext): void {
  const base = {
    tags: ["strategies"],
    params: StrategyParams,
    response: { 200: StrategyTarget, ...errors },
  };
  app.get(TARGET_PATH, { config: READ, schema: base }, async (request) =>
    readTarget(ctx.strategies, request.params, ctx.site.get().nodes),
  );
  const putSchema = { ...base, body: StrategyTargetBody };
  // User-Sitzungen mit Freigabe für das Gerät des Knotens
  const config = { ...ADMIN, grant: grantParam("node") };
  app.put(TARGET_PATH, { config, schema: putSchema }, async (request) => {
    const target = saveTarget(ctx.strategies, request.params, request.body, ctx.site.get().nodes);
    // Der Ausblick des Geräts zeigt sofort den neuen Stand
    ctx.outlook.forget(target.node);
    logTarget(ctx, target, request.auth.actor?.by);
    return target;
  });
}

function logTarget(ctx: CoreContext, target: StrategyTarget, by: string | undefined): void {
  ctx.logger.info("strategy target changed", {
    ...{ strategy: `${target.addon}/${target.strategy}`, node: target.node },
    ...{ enabled: target.enabled, by },
  });
}
