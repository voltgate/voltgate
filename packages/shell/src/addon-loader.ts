// Views der aktiven Addons: Liste vom Core, Module parallel laden (ein Fehler pro Addon),
// Sichtbarkeit nach `requires`
import type { ViewInfo, ViewList, ViewSlot } from "@voltgate/sdk/schema";
import { applyOrder } from "@voltgate/ui";
import { api } from "./api.js";
import { errorText } from "./errors.js";
import { afterSnapshot, subscribe } from "./ws.js";

/** Lädt ein Modul; austauschbar für Tests */
export type ModuleImporter = (url: string) => Promise<unknown>;

const importModule: ModuleImporter = (url) => import(/* @vite-ignore */ url);

/** Sichtbar, wenn die Anlage alle Capabilities aus `requires` hat */
export function isAvailable(view: ViewInfo, capabilities: readonly string[]): boolean {
  return view.requires.every((id) => capabilities.includes(id));
}

/** Schlüssel einer Karte in der Anordnung der Übersicht (`cards`) */
export function cardKey(view: Pick<ViewInfo, "addon" | "element">): string {
  return `${view.addon}/${view.element}`;
}

/** Schlüssel der ersten Zelle, die die Seite selbst füllt („Heute“ der Übersicht) */
export const LEAD_KEY = "lead";

/** Zellen des Rasters: gespeicherte Reihenfolge zuerst, neue danach (Standard: `lead` vorn) */
export function cardKeys(
  views: readonly ViewInfo[],
  lead: boolean,
  order: readonly string[],
): string[] {
  const keys = [...(lead ? [LEAD_KEY] : []), ...views.map(cardKey)];
  return applyOrder(keys, (key) => key, order);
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
  loaded = false;
  private unsubscribe: (() => void)[] = [];

  /** Lädt Liste und Module neu; erst danach zeigen Slots die Elemente */
  async refresh(): Promise<void> {
    const list = await api<ViewList>("/api/v1/views");
    if (needsPageReload(this.views, list.views)) return location.reload();
    this.failed = await loadModules(list.views);
    Object.assign(this, { ...list, loaded: true });
    this.changed();
  }

  /** Neu laden, wenn Addons oder die Anlage sich ändern */
  watch(onError: (err: unknown) => void): void {
    if (this.unsubscribe.length > 0) return;
    // Das erste Ereignis ist der Snapshot; erst Änderungen danach laden neu
    const refresh = () => void this.refresh().catch(onError);
    this.unsubscribe = [
      subscribe("addons", afterSnapshot(refresh)),
      subscribe("site", afterSnapshot(refresh)),
    ];
  }

  forSlot(slot: ViewSlot): ViewInfo[] {
    return this.views.filter((v) => v.slot === slot && isAvailable(v, this.capabilities));
  }

  /** Seiten für die Navigation; die erste ist die Startseite */
  pages(): ViewInfo[] {
    return this.forSlot("page");
  }

  changed(): void {
    this.dispatchEvent(new Event("change"));
  }
}

export const viewStore = new ViewStore();
