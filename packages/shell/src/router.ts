// Hash-Router: feste Routen wie `#/overview` und `#/devices`, Seiten-Addons unter `#/a/<addon-id>/…`
// (Zuordnung in routes.ts); ohne Hash gilt `#/overview`
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { START_PATH } from "./routes.js";

export function currentPath(): string {
  return location.hash.replace(/^#/, "") || START_PATH;
}

export function navigate(path: string): void {
  location.hash = path;
}

/** Rendert den Host bei jedem Wechsel des Hash neu */
export class RouteController implements ReactiveController {
  private readonly onChange = () => this.host.requestUpdate();

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  get path(): string {
    return currentPath();
  }

  hostConnected(): void {
    window.addEventListener("hashchange", this.onChange);
  }

  hostDisconnected(): void {
    window.removeEventListener("hashchange", this.onChange);
  }
}
