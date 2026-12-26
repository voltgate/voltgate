// Typen der Fastify-Instanz mit TypeBox-Provider und Erweiterungen des Cores
import type { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import type { Scope } from "@voltgate/sdk/schema";
import type {
  FastifyBaseLogger,
  FastifyInstance,
  FastifyRequest,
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

/**
 * Geräte, die eine Anfrage schaltet: Eine User-Sitzung kommt auch mit niedrigerer Stufe durch,
 * wenn sie mindestens eines davon schalten darf. Läuft nur für User-Sitzungen, nach der Validierung
 * von Parametern und Body
 */
export type GrantTargets = (request: FastifyRequest) => string[];

/** Zugriffsregel einer geschützten Route */
export interface RouteAccess {
  scope: Scope;
  grant?: GrantTargets;
  /** Auch erlaubt, solange ein Startpasswort gilt (nur der Passwortwechsel) */
  passwordChange?: true;
}

declare module "fastify" {
  interface FastifyRequest {
    auth: RequestAuth;
  }
  interface FastifyContextConfig {
    scope?: RouteScope;
    grant?: GrantTargets;
    passwordChange?: true;
  }
}
