// Typen der Fastify-Instanz mit TypeBox-Provider und Erweiterungen des Cores
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import type { Scope } from "@voltgate/sdk/schema";
import type {
  FastifyBaseLogger,
  FastifyInstance,
  preHandlerAsyncHookHandler,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
} from "fastify";
import type { RequestAuth } from "../auth/service.js";

export type App = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  FastifyBaseLogger,
  TypeBoxTypeProvider
>;

/** Pflichtangabe jeder Route: benötigte Stufe oder `public` */
export type RouteScope = Scope | "public";

declare module "fastify" {
  interface FastifyRequest {
    auth: RequestAuth;
  }
  interface FastifyInstance {
    requireScope(scope: Scope): preHandlerAsyncHookHandler;
  }
  interface FastifyContextConfig {
    scope?: RouteScope;
  }
}
