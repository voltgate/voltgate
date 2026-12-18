// Zugang der CLI zur API des Dev-Cores: Setup des Admins (`admin`/„Admin“), danach ein Admin-Token (Bearer)
export interface DevApi {
  request<T = unknown>(method: string, path: string, body?: unknown): Promise<T>;
  upload(zip: Uint8Array): Promise<void>;
}

/** Anmeldename des Admins der Dev-Sitzung */
export const DEV_LOGIN = "admin";

/** Legt den Admin an und erzeugt ein Token für die weiteren Anfragen */
export async function connectApi(url: string, password: string): Promise<DevApi> {
  const json = { name: "Admin", login: DEV_LOGIN, password };
  const setup = await call(url, "POST", "/api/v1/auth/setup", { json });
  const cookie = setup.headers.get("set-cookie")?.split(";")[0] ?? "";
  const headers = { cookie, origin: url };
  const created = await call(url, "POST", "/api/v1/auth/tokens", {
    json: { name: "voltgate-addon dev", scope: "admin" },
    headers,
  });
  const { token } = (await created.json()) as { token: string };
  return apiWithToken(url, token);
}

function apiWithToken(url: string, token: string): DevApi {
  const headers = { authorization: `Bearer ${token}` };
  return {
    request: async <T>(method: string, path: string, body?: unknown) => {
      const response = await call(url, method, path, { json: body, headers });
      return (response.status === 204 ? undefined : await response.json()) as T;
    },
    upload: async (zip) => {
      const zipHeaders = { ...headers, "content-type": "application/zip" };
      await call(url, "POST", "/api/v1/addons", { body: zip, headers: zipHeaders });
    },
  };
}

interface CallOptions {
  json?: unknown;
  body?: Uint8Array;
  headers?: Record<string, string>;
}

/** Anfrage; ein Fehlerstatus wirft mit Code und Meldung der API */
async function call(url: string, method: string, path: string, opts: CallOptions) {
  const json = opts.json === undefined ? {} : { "content-type": "application/json" };
  const response = await fetch(url + path, {
    method,
    headers: { ...json, ...opts.headers },
    body: opts.json === undefined ? opts.body : JSON.stringify(opts.json),
  });
  if (response.ok) return response;
  const text = await response.text();
  throw new Error(`${method} ${path}: ${response.status} ${describeBody(text)}`);
}

/** `code message` einer Fehlerantwort; ohne JSON der Anfang des Texts */
function describeBody(text: string): string {
  if (!text.trimStart().startsWith("{")) return text.slice(0, 200);
  const body = JSON.parse(text) as { code?: string; message?: string };
  return `${body.code ?? ""} ${body.message ?? ""}`.trim();
}
