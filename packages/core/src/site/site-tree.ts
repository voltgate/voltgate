// Anlagenbaum: Wurzel, Kinder und Pfad eines Knotens (der Baum selbst ist abgeleitet, `derive.ts`)
import type { SiteNode } from "@voltgate/sdk/schema";

export class SiteTree {
  private readonly byId = new Map<string, SiteNode>();

  constructor(readonly nodes: readonly SiteNode[]) {
    for (const node of nodes) if (!this.byId.has(node.id)) this.byId.set(node.id, node);
  }

  get(id: string): SiteNode | undefined {
    return this.byId.get(id);
  }

  get root(): SiteNode | undefined {
    return this.nodes.find((node) => node.type === "grid");
  }

  children(id: string): SiteNode[] {
    return this.nodes.filter((node) => node.parent === id);
  }

  /** Knoten bis zur Wurzel, beginnend beim Knoten selbst; bricht bei einem Zyklus ab */
  pathToRoot(id: string): SiteNode[] {
    const path: SiteNode[] = [];
    let node = this.byId.get(id);
    while (node && !path.includes(node)) {
      path.push(node);
      node = node.parent === null ? undefined : this.byId.get(node.parent);
    }
    return path;
  }
}
