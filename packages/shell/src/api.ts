// Aufrufe der REST-API; Fehler kommen als ApiError mit stabilem Code
import { isRecord } from "@voltgate/sdk/internal";

export class ApiError extends Error {
  override name = "ApiError";

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export interface ApiInit {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  /** JSON-Body */
  body?: unknown;
  /** Datei als Body (z. B. ZIP), statt `body` */
  file?: { data: Blob; type: string };
  /** Zusätzliche Header, z. B. `accept-language` */
  headers?: Record<string, string>;
}

/** Anfrage an den Core, Antwort als JSON; Cookies gehen mit (gleiche Herkunft) */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const body = requestBody(init);
  const response = await fetch(path, {
    method: init.method ?? "GET",
    credentials: "same-origin",
    ...body,
    headers: { ...(body.headers as Record<string, string> | undefined), ...init.headers },
  });
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) throw toApiError(response.status, data);
  return data as T;
}

function requestBody(init: ApiInit): Pick<RequestInit, "headers" | "body"> {
  if (init.file) return { headers: { "content-type": init.file.type }, body: init.file.data };
  if (init.body === undefined) return {};
  return { headers: { "content-type": "application/json" }, body: JSON.stringify(init.body) };
}

function toApiError(status: number, data: unknown): ApiError {
  if (!isRecord(data)) return new ApiError(status, "http-error", `HTTP ${status}`);
  const details = isRecord(data.details) ? data.details : {};
  return new ApiError(
    status,
    typeof data.code === "string" ? data.code : "http-error",
    typeof data.message === "string" ? data.message : "",
    details,
  );
}
