// Fastify-App: TypeBox-Validierung, OpenAPI 3.2, WebSocket, Fehlerantworten, statische Dateien
import cookie from "@fastify/cookie";
import swagger from "@fastify/swagger";
import { TypeBoxValidatorCompiler, type TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import websocket from "@fastify/websocket";
import { errorBody, HttpError } from "@voltgate/sdk/internal";
import Fastify, {
  type FastifyError,
  type FastifyReply,
  type FastifyRequest,
  LogController,
} from "fastify";
import { readFileSync } from "node:fs";
import { createClock } from "../clock.js";
import type { CoreContext } from "../context.js";
import type { CoreLogger } from "../logger.js";
import { API_VERSION } from "../version.js";
import { toFastifyLogger } from "./fastify-logger.js";
import { registerAuth } from "./plugins/auth.js";
import { registerHostCheck } from "./plugins/host.js";
import { registerOriginCheck } from "./plugins/origin.js";
import { registerSecurityHeaders } from "./plugins/security-headers.js";
import { addonRoutes } from "./routes/addons.js";
import { marketplaceRoutes } from "./routes/marketplace.js";
import { deviceRoutes } from "./routes/devices.js";
import { authRoutes } from "./routes/auth.js";
import { userRoutes } from "./routes/users.js";
import { dashboardRoutes } from "./routes/dashboard.js";
import { favoriteRoutes } from "./routes/favorites.js";
import { notificationRoutes } from "./routes/notifications.js";
import { i18nRoutes } from "./routes/i18n.js";
import { settingsRoutes } from "./routes/settings.js";
import { siteRoutes } from "./routes/site.js";
import { assetRoutes } from "./routes/assets.js";
import { houseRoutes } from "./routes/house.js";
import { controlRoutes } from "./routes/control.js";
import { strategyRoutes } from "./routes/strategies.js";
import { historyRoutes } from "./routes/history.js";
import { backupRoutes } from "./routes/backup.js";
import { discoveryRoutes } from "./routes/discovery.js";
import { viewRoutes } from "./routes/views.js";
import { systemRoutes, systemHealth } from "./routes/system.js";
import { platformRoutes } from "./routes/platform.js";
import type { App } from "./types.js";
import { closeSocketsOnShutdown } from "./shutdown.js";
import { registerAddonFiles, registerShell, registerVendor } from "./static.js";
import { wsRoutes } from "./ws.js";

/** Größe eines Request-Body (ZIP-Uploads haben eigene Grenzen) */
const BODY_LIMIT = 1024 * 1024;

export interface AppOptions {
  /** Zusätzliche Routen, z. B. im Test der API-Snapshots */
  extend?: (app: App, ctx: CoreContext) => void;
}

/** Baut die App mit allen Routen; `listen` macht der Aufrufer */
export async function createApp(ctx: CoreContext, options: AppOptions = {}): Promise<App> {
  const app = createFastify(ctx);
  await registerPlugins(app, ctx.logger);
  registerSecurityHeaders(app);
  registerHostCheck(app, ctx);
  registerAuth(app, ctx.auth, (id) => ctx.assets.repo.find(id));
  registerOriginCheck(app);
  app.setErrorHandler((err, request, reply) =>
    handleError(ctx, err as FastifyError, request, reply),
  );
  app.setNotFoundHandler(notFound);
  registerRoutes(app, ctx);
  options.extend?.(app, ctx);
  await registerShell(app, ctx);
  ctx.events.register("system", () => systemHealth(ctx));
  return app;
}

function createFastify(ctx: CoreContext): App {
  return Fastify({
    loggerInstance: toFastifyLogger(ctx.logger),
    logController: new LogController({ disableRequestLogging: true }),
    exposeHeadRoutes: false,
    bodyLimit: BODY_LIMIT,
    trustProxy: false,
    // Beim Herunterfahren alle Verbindungen schließen, auch mit laufender Anfrage: Sonst hängt
    // `app.close()` an einem offenen Browser, und die Regelung erreicht `shutdown()` nicht
    forceCloseConnections: true,
    https: ctx.config.https ? readHttps(ctx.config.https) : null,
  })
    .setValidatorCompiler(TypeBoxValidatorCompiler)
    .withTypeProvider<TypeBoxTypeProvider>();
}

function readHttps(https: { cert: string; key: string }) {
  return { cert: readFileSync(https.cert, "utf8"), key: readFileSync(https.key, "utf8") };
}

async function registerPlugins(app: App, logger: CoreLogger): Promise<void> {
  await app.register(cookie);
  await app.register(swagger, { openapi: OPENAPI });
  // Frist für den Close-Frame in Echtzeit, unabhängig von `timeScale`
  const preClose = closeSocketsOnShutdown(createClock(1), logger);
  await app.register(websocket, { options: { maxPayload: 64 * 1024 }, preClose });
  app.addHook("onResponse", async (request, reply) => {
    const fields = {
      method: request.method,
      path: request.routeOptions.url,
      status: reply.statusCode,
    };
    request.log.debug(fields, "request");
  });
}

const OPENAPI = {
  openapi: "3.2.0",
  info: { title: "voltgate API", version: API_VERSION },
  components: {
    securitySchemes: {
      cookieAuth: { type: "apiKey", in: "cookie", name: "voltgate_session" },
      bearerAuth: { type: "http", scheme: "bearer" },
    },
  },
} as const;

/** Routen unter /api/v1 in fester Reihenfolge */
const API_ROUTES = [
  systemRoutes,
  platformRoutes,
  authRoutes,
  userRoutes,
  favoriteRoutes,
  dashboardRoutes,
  settingsRoutes,
  i18nRoutes,
  addonRoutes,
  marketplaceRoutes,
  deviceRoutes,
  siteRoutes,
  assetRoutes,
  notificationRoutes,
  houseRoutes,
  controlRoutes,
  strategyRoutes,
  historyRoutes,
  backupRoutes,
  discoveryRoutes,
  viewRoutes,
  wsRoutes,
];

function registerRoutes(app: App, ctx: CoreContext): void {
  for (const routes of API_ROUTES) routes(app, ctx);
  registerAddonFiles(app, ctx);
  registerVendor(app, ctx.config.vendorDir);
}

/** HttpError → Status und `{code, message, details}`; Validierung → 400; Rest → 500 mit Log */
function handleError(
  ctx: CoreContext,
  err: FastifyError,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const known = knownError(err);
  if (known) return reply.status(known.status).send(known.body);
  const path = request.routeOptions.url;
  ctx.logger.error("request failed", { method: request.method, path, error: err.message });
  return reply.status(500).send({ code: "internal", message: "Internal error" });
}

/** Fehler mit Status < 500 (eigene, Validierung, Fastify) als Antwort; sonst `undefined` */
function knownError(err: FastifyError) {
  if (err instanceof HttpError) return { status: err.status, body: errorBody(err) };
  if (err.validation) {
    const body = { code: "validation", message: err.message, details: { issues: err.validation } };
    return { status: 400, body };
  }
  const status = err.statusCode ?? 500;
  if (status >= 500) return undefined;
  return { status, body: { code: clientErrorCode(err), message: err.message } };
}

function clientErrorCode(err: FastifyError): string {
  return err.code
    ? err.code
        .replace(/^FST_ERR_/, "")
        .toLowerCase()
        .replace(/_/g, "-")
    : "bad-request";
}

function notFound(request: FastifyRequest, reply: FastifyReply) {
  return reply.status(404).send({
    code: "not-found",
    message: `${request.method} ${request.url.split("?")[0]} not found`,
  });
}
