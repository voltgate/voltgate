// Brücke vom logfmt-Logger zur pino-Schnittstelle, die Fastify als `loggerInstance` erwartet
import type { LogFields, LogMethod } from "@voltgate/sdk";
import { errorMessage, isRecord } from "@voltgate/sdk/internal";
import type { FastifyBaseLogger } from "fastify";
import type { CoreLogger } from "../logger.js";

/** pino-Aufrufe `log.info(obj, msg)` und `log.info(msg)` → `logger.info(msg, fields)` */
export function toFastifyLogger(logger: CoreLogger): FastifyBaseLogger {
  const method = (write: LogMethod) => (first: unknown, second?: unknown) => {
    if (typeof first === "string") write(first);
    else write(typeof second === "string" ? second : "", pinoFields(first));
  };
  return {
    // Folgt dem Level zur Laufzeit (`CoreLogger.setLevel`)
    get level() {
      return logger.isDebug ? "debug" : "info";
    },
    fatal: method(logger.error),
    error: method(logger.error),
    warn: method(logger.warn),
    info: method(logger.info),
    debug: method(logger.debug),
    trace: () => undefined,
    silent: () => undefined,
    child: (bindings: unknown) => toFastifyLogger(logger.child(pinoFields(bindings))),
  } as FastifyBaseLogger;
}

/** Übernimmt einfache Werte; `err` wird zur Meldung, `req`/`res` zu Methode, Pfad und Status */
function pinoFields(input: unknown): LogFields {
  if (!isRecord(input)) return {};
  const fields: LogFields = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "err" || key === "error") fields.error = errorMessage(value);
    else if (key === "req" && isRecord(value)) Object.assign(fields, requestFields(value));
    else if (key === "res" && isRecord(value)) fields.status = Number(value.statusCode);
    else if (isPrimitive(value)) fields[key] = value;
  }
  return fields;
}

function requestFields(req: Record<string, unknown>): LogFields {
  return { method: String(req.method), path: redactPath(String(req.url)) };
}

function isPrimitive(value: unknown): value is string | number | boolean | null {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

/** Query-Strings können Tokens enthalten und kommen nie ins Log */
export function redactPath(url: string): string {
  const query = url.indexOf("?");
  return query === -1 ? url : `${url.slice(0, query)}?***`;
}
