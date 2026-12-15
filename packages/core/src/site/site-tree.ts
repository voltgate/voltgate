// Anlagenbaum: Validierung (eine Wurzel, keine Zyklen, passende Capabilities), Pfad und Kinder
import {
  CircuitSettings,
  StorageSettings,
  NODE_CAPABILITIES,
  type SiteIssue,
  type SiteNode,
} from "@voltgate/sdk/schema";
import { Value } from "typebox/value";

/** Unter diesen Knoten dürfen andere hängen */
const CONTAINERS = new Set(["grid", "circuit", "measurement"]);

/** Liefert zu einer Gerätekennung die Capabilities oder `undefined` (unbekannt) */
export type DeviceLookup = (id: string) => readonly string[] | undefined;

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

  /** Alle Fehler; leer heißt gültig */
  validate(devices: DeviceLookup): SiteIssue[] {
    return [
      ...this.rootIssues(),
      ...this.nodes.flatMap((node, index) => [
        ...this.identityIssues(node, index),
        ...this.parentIssues(node),
        ...bindingIssues(node, devices),
        ...settingsIssues(node),
      ]),
      ...duplicateBindings(this.nodes),
    ];
  }

  private rootIssues(): SiteIssue[] {
    const grids = this.nodes.filter((node) => node.type === "grid");
    if (grids.length === 0) return [issue("", "nodes", "grid-missing")];
    return grids.slice(1).map((node) => issue(node.id, "type", "grid-duplicate"));
  }

  private identityIssues(node: SiteNode, index: number): SiteIssue[] {
    const first = this.nodes.findIndex((each) => each.id === node.id);
    return first === index ? [] : [issue(node.id, "id", "duplicate")];
  }

  private parentIssues(node: SiteNode): SiteIssue[] {
    if (node.type === "grid")
      return node.parent === null ? [] : [issue(node.id, "parent", "grid-parent")];
    if (node.parent === null) return [issue(node.id, "parent", "parent-missing")];
    const parent = this.byId.get(node.parent);
    if (!parent) return [issue(node.id, "parent", "parent-unknown")];
    if (!CONTAINERS.has(parent.type)) return [issue(node.id, "parent", "parent-invalid")];
    const path = this.pathToRoot(node.id);
    return path.at(-1)?.type === "grid" ? [] : [issue(node.id, "parent", "cycle")];
  }
}

/** Gerät und Capability: beide oder keins, Capability passend zum Typ und vom Gerät geboten */
function bindingIssues(node: SiteNode, devices: DeviceLookup): SiteIssue[] {
  const { device, capability } = node;
  if (device === undefined && capability === undefined) return [];
  if (device === undefined) return [issue(node.id, "device", "device-missing")];
  if (capability === undefined) return [issue(node.id, "capability", "capability-missing")];
  if (!NODE_CAPABILITIES[node.type].includes(capability))
    return [issue(node.id, "capability", "capability-invalid")];
  const provides = devices(device);
  if (!provides) return [issue(node.id, "device", "device-unknown")];
  return provides.includes(capability)
    ? []
    : [issue(node.id, "capability", "capability-not-provided")];
}

/** Settings nur für Stromkreise und Speicher; alle anderen Knoten haben keine */
const SETTINGS_SCHEMAS: Partial<
  Record<SiteNode["type"], typeof CircuitSettings | typeof StorageSettings>
> = {
  grid: CircuitSettings,
  circuit: CircuitSettings,
  storage: StorageSettings,
};

function settingsIssues(node: SiteNode): SiteIssue[] {
  const schema = SETTINGS_SCHEMAS[node.type];
  const valid = schema
    ? Value.Check(schema, node.settings)
    : Object.keys(node.settings).length === 0;
  return valid ? [] : [issue(node.id, "settings", "settings-invalid")];
}

/** Ein Gerät darf mehrere Knoten bedienen, aber jede Capability nur einmal (sonst doppelt gezählt) */
function duplicateBindings(nodes: readonly SiteNode[]): SiteIssue[] {
  const seen = new Set<string>();
  const issues: SiteIssue[] = [];
  for (const node of nodes) {
    if (node.device === undefined || node.capability === undefined) continue;
    const key = `${node.device} ${node.capability}`;
    if (seen.has(key)) issues.push(issue(node.id, "device", "device-duplicate"));
    seen.add(key);
  }
  return issues;
}

function issue(node: string, field: string, code: string): SiteIssue {
  return { node, field, code };
}
