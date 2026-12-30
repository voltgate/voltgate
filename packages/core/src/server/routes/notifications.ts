// /api/v1/assets/:id/notifications: Benachrichtigungen je Gerät. Die Stufe je Meldung prüft
// `NotificationService`, weil sie vom Pfad-Parameter abhängt (→ ADR-040)
import {
  AssetNotifications,
  AssetParams,
  ErrorResponse,
  NotificationModeBody,
  NotificationRuleParams,
  RunSettings,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["assets"];
const READ = { scope: "read" } as const;
const ADMIN = { scope: "admin" } as const;
const response = {
  ...{ 200: AssetNotifications, 400: ErrorResponse, 401: ErrorResponse, 403: ErrorResponse },
  ...{ 404: ErrorResponse, 422: ErrorResponse },
};
const PATH = "/api/v1/assets/:id/notifications";

const base = { tags: TAGS, params: AssetParams, response };

export function notificationRoutes(app: App, ctx: CoreContext): void {
  const schema = {
    ...base,
    description: "Notification rules of a device, detection of finished runs and delivery",
  };
  app.get(PATH, { config: READ, schema }, async (request) =>
    ctx.notifications.read(request.params.id),
  );
  ruleRoute(app, ctx);
  runRoute(app, ctx);
}

function ruleRoute(app: App, ctx: CoreContext): void {
  const schema = {
    ...{ ...base, params: NotificationRuleParams, body: NotificationModeBody },
    description:
      "Set a rule; started and finished need a user session or scope admin, all others scope admin",
  };
  app.put(`${PATH}/rules/:kind`, { config: READ, schema }, async (request) => {
    const { id, kind } = request.params;
    return ctx.notifications.setMode(id, kind, request.body.mode, request.auth);
  });
}

function runRoute(app: App, ctx: CoreContext): void {
  const schema = {
    ...{ ...base, body: RunSettings },
    description: "When a consumer counts as finished; for chargers only delay applies",
  };
  app.put(`${PATH}/run`, { config: ADMIN, schema }, async (request) =>
    ctx.notifications.setRun(request.params.id, request.body, request.auth),
  );
}
