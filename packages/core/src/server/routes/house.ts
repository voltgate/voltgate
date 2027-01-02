// /api/v1/house: Etagen, Räume, Stromkreise, Netzgrenzen und Vergütung für Einspeisung lesen (read)
// und ändern (admin)
import {
  Circuit,
  CircuitBody,
  ErrorResponse,
  FeedInBody,
  Floor,
  FloorList,
  FloorNameBody,
  FloorParams,
  FloorsBody,
  GeocodeBody,
  GeocodeResult,
  GridLimits,
  HouseInfo,
  HouseParams,
  LocationServices,
  OkResponse,
  Room,
  RoomBody,
} from "@voltgate/sdk/schema";
import type { CoreContext } from "../../context.js";
import { geocodeLanguage } from "../../house/geocode.js";
import type { App } from "../types.js";

const TAGS = ["house"];
const errors = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ErrorResponse,
  422: ErrorResponse,
};
const ADMIN = { scope: "admin" } as const;
const byId = { tags: TAGS, params: HouseParams };

export function houseRoutes(app: App, ctx: CoreContext): void {
  const schema = { tags: TAGS, response: { 200: HouseInfo, ...errors } };
  app.get("/api/v1/house", { config: { scope: "read" }, schema }, async () => ctx.house.info());
  floorRoutes(app, ctx);
  roomRoutes(app, ctx);
  circuitRoutes(app, ctx);
  locationRoutes(app, ctx);
  gridRoutes(app, ctx);
}

/** Netzanschluss: Grenzen und Vergütung für Einspeisung */
function gridRoutes(app: App, ctx: CoreContext): void {
  const gridSchema = { tags: TAGS, body: GridLimits, response: { 200: GridLimits, ...errors } };
  app.put("/api/v1/house/grid", { config: ADMIN, schema: gridSchema }, async (request) =>
    ctx.house.setGrid(request.body),
  );
  const feedInSchema = { tags: TAGS, body: FeedInBody, response: { 200: FeedInBody, ...errors } };
  app.put("/api/v1/house/feed-in", { config: ADMIN, schema: feedInSchema }, async (request) => ({
    rates: ctx.house.setFeedIn(request.body.rates),
  }));
}

function floorRoutes(app: App, ctx: CoreContext): void {
  const countSchema = { tags: TAGS, body: FloorsBody, response: { 200: FloorList, ...errors } };
  app.put("/api/v1/house/floors", { config: ADMIN, schema: countSchema }, async (request) => ({
    floors: ctx.house.setFloors(request.body),
  }));
  const nameSchema = {
    ...{ tags: TAGS, params: FloorParams, body: FloorNameBody },
    response: { 200: Floor, ...errors },
  };
  app.put("/api/v1/house/floors/:id", { config: ADMIN, schema: nameSchema }, async (request) =>
    ctx.house.renameFloor(request.params.id, request.body.name),
  );
}

function roomRoutes(app: App, ctx: CoreContext): void {
  const createSchema = { tags: TAGS, body: RoomBody, response: { 201: Room, ...errors } };
  app.post("/api/v1/house/rooms", { config: ADMIN, schema: createSchema }, async (req, reply) =>
    reply.status(201).send(ctx.house.createRoom(req.body)),
  );
  const updateSchema = { ...byId, body: RoomBody, response: { 200: Room, ...errors } };
  app.put("/api/v1/house/rooms/:id", { config: ADMIN, schema: updateSchema }, async (request) =>
    ctx.house.updateRoom(request.params.id, request.body),
  );
  const deleteSchema = { ...byId, response: { 200: OkResponse, ...errors } };
  app.delete("/api/v1/house/rooms/:id", { config: ADMIN, schema: deleteSchema }, async (req) => {
    ctx.house.deleteRoom(req.params.id);
    return { ok: true as const };
  });
}

function circuitRoutes(app: App, ctx: CoreContext): void {
  const createSchema = { tags: TAGS, body: CircuitBody, response: { 201: Circuit, ...errors } };
  app.post("/api/v1/house/circuits", { config: ADMIN, schema: createSchema }, async (req, reply) =>
    reply.status(201).send(ctx.house.createCircuit(req.body)),
  );
  const updateSchema = { ...byId, body: CircuitBody, response: { 200: Circuit, ...errors } };
  app.put("/api/v1/house/circuits/:id", { config: ADMIN, schema: updateSchema }, async (req) =>
    ctx.house.updateCircuit(req.params.id, req.body),
  );
  const deleteSchema = { ...byId, response: { 200: OkResponse, ...errors } };
  app.delete("/api/v1/house/circuits/:id", { config: ADMIN, schema: deleteSchema }, async (req) => {
    ctx.house.deleteCircuit(req.params.id);
    return { ok: true as const };
  });
}

/** Adresssuche (POST, damit die Adresse nicht in URL-Logs landet) und eingerichtete Dienste */
function locationRoutes(app: App, ctx: CoreContext): void {
  const geocodeSchema = {
    ...{ tags: TAGS, body: GeocodeBody },
    response: { 200: GeocodeResult, 502: ErrorResponse, 503: ErrorResponse, ...errors },
  };
  app.post("/api/v1/house/geocode", { config: ADMIN, schema: geocodeSchema }, async (req) => {
    const lang = geocodeLanguage(req.headers["accept-language"]);
    return { results: await ctx.geocode.search(req.body.q, lang) };
  });
  const servicesSchema = { tags: TAGS, response: { 200: LocationServices, ...errors } };
  app.get(
    "/api/v1/house/location-services",
    { config: ADMIN, schema: servicesSchema },
    async () => ({
      geocode: ctx.config.geocodeUrl !== "",
      tileUrl: ctx.config.tileUrl || null,
    }),
  );
}
