// /api/v1/history: Rohwerte der letzten 24 h, Messreihen, Energie pro Zeitraum, Sitzungen (JSON, CSV)
import {
  EnergyQuery,
  EnergyReport,
  ErrorResponse,
  HistoryLive,
  HistoryLiveQuery,
  HistorySeries,
  SeriesQuery,
  SessionList,
  SessionQuery,
} from "@voltgate/sdk/schema";
import Type from "typebox";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

const TAGS = ["history"];
const READ = { scope: "read" } as const;
const errors = { 400: ErrorResponse, 401: ErrorResponse, 422: ErrorResponse, 403: ErrorResponse };

export function historyRoutes(app: App, ctx: CoreContext): void {
  const schema = <Q, R>(querystring: Q, response: R) => ({
    tags: TAGS,
    querystring,
    response: { 200: response, ...errors },
  });
  const live = { config: READ, schema: schema(HistoryLiveQuery, HistoryLive) };
  app.get("/api/v1/history/live", live, async (request) => ctx.history.live(request.query));
  const series = { config: READ, schema: schema(SeriesQuery, HistorySeries) };
  app.get("/api/v1/history/series", series, async (request) => ctx.history.series(request.query));
  const energy = { config: READ, schema: schema(EnergyQuery, EnergyReport) };
  app.get("/api/v1/history/energy", energy, async (request) => ctx.history.energy(request.query));
  const sessions = { config: READ, schema: schema(SessionQuery, SessionList) };
  app.get("/api/v1/history/sessions", sessions, async (request) =>
    ctx.history.sessionList(request.query),
  );
  csvRoute(app, ctx);
}

function csvRoute(app: App, ctx: CoreContext): void {
  const csv = Type.String({ description: "text/csv" });
  const schema = { tags: TAGS, querystring: SessionQuery, response: { 200: csv, ...errors } };
  app.get("/api/v1/history/sessions.csv", { config: READ, schema }, async (request, reply) =>
    reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", 'attachment; filename="voltgate-sessions.csv"')
      .send(ctx.history.sessionsCsv(request.query)),
  );
}
