// Routen der Addons (`/items/:id`): Abgleich einer Anfrage im Core und im Worker
import { HttpError } from "./errors.js";

export interface RouteMatch<R> {
  route: R;
  /** Benannte Parameter, dekodiert */
  params: Record<string, string>;
}

/** Erste Route mit passendem Pfad und passender Methode; passt nur der Pfad: 405, sonst 404 */
export function requireRoute<R extends { method: string; path: string }>(
  routes: readonly R[],
  method: string,
  path: string,
): RouteMatch<R> {
  let pathMatched = false;
  for (const route of routes) {
    const params = matchPath(route.path, path);
    if (!params) continue;
    pathMatched = true;
    if (route.method === method) return { route, params };
  }
  if (pathMatched)
    throw new HttpError(405, "method-not-allowed", `${method} not allowed on ${path}`);
  throw new HttpError(404, "not-found", `Unknown addon route ${path}`);
}

/** Parameter, wenn `path` auf das Muster passt, sonst null */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const expected = pattern.split("/");
  const actual = path.split("/");
  if (expected.length !== actual.length) return null;
  const params: Record<string, string> = {};
  for (const [index, part] of expected.entries()) {
    const value = actual[index] ?? "";
    if (part.startsWith(":") && value !== "") params[part.slice(1)] = safeDecode(value);
    else if (part !== value) return null;
  }
  return params;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // Ungültige Escape-Folge: Wert unverändert weitergeben
    return value;
  }
}
