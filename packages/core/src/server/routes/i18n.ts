// /api/v1/i18n: verfügbare Sprachen; /api/v1/i18n/<lang>: zusammengeführtes Wörterbuch mit ETag
import { I18nMessages, I18nParams, LocaleList } from "@voltgate/sdk/schema";
import Type from "typebox";
import type { CoreContext } from "../../context.js";
import type { App } from "../types.js";

export function i18nRoutes(app: App, ctx: CoreContext): void {
  const listSchema = { tags: ["i18n"], response: { 200: LocaleList } };
  app.get("/api/v1/i18n", { config: { scope: "public" }, schema: listSchema }, async () => ({
    locales: ctx.i18n.locales(),
  }));
  dictionaryRoute(app, ctx);
}

function dictionaryRoute(app: App, ctx: CoreContext): void {
  app.get(
    "/api/v1/i18n/:lang",
    {
      config: { scope: "public" },
      schema: {
        tags: ["i18n"],
        params: I18nParams,
        response: { 200: I18nMessages, 304: Type.Null({ description: "Not modified" }) },
      },
    },
    async (request, reply) => {
      const { messages, etag } = ctx.i18n.dictionary(request.params.lang);
      reply.header("etag", etag).header("cache-control", "no-cache");
      if (request.headers["if-none-match"] === etag) return reply.status(304).send(null);
      return messages;
    },
  );
}
