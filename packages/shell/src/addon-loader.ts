// Views der aktiven Addons: Liste vom Core, Module parallel laden (ein Fehler pro Addon),
// Sichtbarkeit nach `requires` und Reihenfolge der Dashboard-Karten
import type { DashboardSettings, ViewInfo, ViewList, ViewSlot } from "@voltgate/sdk/schema";
import { api } from "./api.js";
import { errorText } from "./errors.js";
import { subscribe } from "./ws.js";

/** Lädt ein Modul; austauschbar für Tests */
export type ModuleImporter = (url: string) => Promise<unknown>;

const importModule: ModuleImporter = (url) => import(/* @vite-ignore */ url);

/** Sichtbar, wenn die Anlage alle Capabilities aus `requires` hat */
export function isAvailable(view: ViewInfo, capabilities: readonly string[]): boolean {
  return view.requires.every((id) => capabilities.includes(id));
}

/** Schlüssel einer Karte in `dashboard.order` */
export function cardKey(view: Pick<ViewInfo, "addon" | "element">): string {
  return `${view.addon}/${view.element}`;
}

/** Gespeicherte Reihenfolge zuerst, neue Karten danach in der Reihenfolge der Views */
export function orderCards(views: readonly ViewInfo[], order: readonly string[]): ViewInfo[] {
  const rank = (view: ViewInfo) => {
    const index = order.indexOf(cardKey(view));
    return index === -1 ? order.length : index;
  };
  return [...views].sort((a, b) => rank(a) - rank(b));
}

/** Module parallel laden; liefert die Fehler pro Addon (fehlendes Element zählt als Fehler) */
export async function loadModules(
  views: readonly ViewInfo[],
  importer: ModuleImporter = importModule,
): Promise<Map<string, string>> {
  const modules = [...new Map(views.map((view) => [view.module, view])).values()];
  const results = await Promise.allSettled(modules.map((view) => importer(view.module)));
  const failed = new Map<string, string>();
  results.forEach((result, index) => {
    const view = modules[index];
    if (view && result.status === "rejected") failed.set(view.addon, errorText(result.reason));
  });
  for (const view of views) {
    if (!failed.has(view.addon) && !customElements.get(view.element))
      failed.set(view.addon, `<${view.element}> not defined`);
  }
  return failed;
}

/**
 * Ein Element lässt sich nicht neu definieren: hat ein schon geladenes Element ein neues Modul (Update
 * oder `voltgate-addon dev`), hilft nur ein Neuladen der Seite
 */
export function needsPageReload(previous: readonly ViewInfo[], next: readonly ViewInfo[]): boolean {
  const loaded = new Map(previous.map((view) => [view.element, view.module]));
  return next.some((view) => {
    const module = loaded.get(view.element);
    return module !== undefined && module !== view.module && !!customElements.get(view.element);
  });
}

class ViewStore extends EventTarget {
  views: ViewInfo[] = [];
  capabilities: string[] = [];
  settings: ViewList["settings"] = {};
  /** Fehler beim Laden pro Addon */
  failed = new Map<string, string>();
  order: string[] = [];
  loaded = false;
  private unsubscribe: (() => void)[] = [];

  /** Lädt Liste und Module neu; erst danach zeigen Slots die Elemente */
  async refresh(): Promise<void> {
    const [list, dashboard] = await Promise.all([
      api<ViewList>("/api/v1/views"),
      api<DashboardSettings>("/api/v1/settings/dashboard"),
    ]);
    if (needsPageReload(this.views, list.views)) return location.reload();
    this.failed = await loadModules(list.views);
    Object.assign(this, { ...list, order: dashboard.order, loaded: true });
    this.changed();
  }

  /** Neu laden, wenn Addons oder die Anlage sich ändern */
  watch(onError: (err: unknown) => void): void {
    if (this.unsubscribe.length > 0) return;
    // Das erste Ereignis ist der Snapshot; erst Änderungen danach laden neu
    const afterSnapshot = () => {
      let seen = false;
      return () => {
        if (seen) void this.refresh().catch(onError);
        seen = true;
      };
    };
    this.unsubscribe = [subscribe("addons", afterSnapshot()), subscribe("site", afterSnapshot())];
  }

  forSlot(slot: ViewSlot): ViewInfo[] {
    const views = this.views.filter((v) => v.slot === slot && isAvailable(v, this.capabilities));
    return slot === "dashboard.card" ? orderCards(views, this.order) : views;
  }

  /** Seiten für die Navigation; die erste ist die Startseite */
  pages(): ViewInfo[] {
    return this.forSlot("page");
  }

  async saveOrder(order: string[]): Promise<void> {
    const saved = await api<DashboardSettings>("/api/v1/settings/dashboard", {
      method: "PUT",
      body: { order },
    });
    this.order = saved.order;
    this.changed();
  }

  changed(): void {
    this.dispatchEvent(new Event("change"));
  }
}

export const viewStore = new ViewStore();
