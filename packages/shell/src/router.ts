// Hash-Router: `#/`, `#/settings/security`, später `#/a/<addon-id>/…` für Seiten-Addons
import type { ReactiveController, ReactiveControllerHost } from "lit";

export function currentPath(): string {
  return location.hash.replace(/^#/, "") || "/";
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
