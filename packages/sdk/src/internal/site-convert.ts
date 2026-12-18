// Umwandlung eines alten Anlagenbaums (bis 0.6) in Geräte, Stromkreise und Netzgrenzen. Rein, genutzt
// von der Migration 007 und vom Import eines Backups der Version 1.
import type { CircuitSettings, SiteNode } from "../schema/site.js";
import type { AssetFn } from "./asset-capability.js";

export interface ConvertedAsset {
  id: string;
  device: string;
  function: AssetFn;
  name: string;
  circuit: string | null;
  switchable: boolean;
  settings: Record<string, unknown>;
  sort: number;
}

export interface ConvertedCircuit {
  id: string;
  name: string;
  parent: string | null;
  maxCurrent: number | null;
  maxPower: number | null;
  /** Messpunkt-Gerät als Zähler */
  meter: string | null;
  sort: number;
}

export interface DroppedNode {
  node: string;
  type: SiteNode["type"];
  reason: "no-device" | "unknown-device";
}

export interface ConvertedSite {
  assets: ConvertedAsset[];
  circuits: ConvertedCircuit[];
  grid: CircuitSettings;
  dropped: DroppedNode[];
}

const MAX_ID = 63;

/** Wandelt den Baum um; `deviceIds` sind die vorhandenen Verbindungen */
export function convertSite(
  nodes: readonly SiteNode[],
  deviceIds: ReadonlySet<string>,
): ConvertedSite {
  const tree = new Tree(nodes);
  const result: ConvertedSite = { assets: [], circuits: [], grid: {}, dropped: [] };
  nodes.forEach((node, sort) => convertNode(tree, node, sort, deviceIds, result));
  return result;
}

function convertNode(
  tree: Tree,
  node: SiteNode,
  sort: number,
  deviceIds: ReadonlySet<string>,
  result: ConvertedSite,
): void {
  const known = node.device !== undefined && deviceIds.has(node.device);
  if (node.type === "grid") {
    result.grid = limitsOf(node);
    if (known) result.assets.push(assetOf(node, "grid", null, sort));
    return;
  }
  if (tree.isCircuit(node)) return convertCircuit(tree, node, sort, known, result);
  if (!known) return void result.dropped.push(droppedOf(node));
  result.assets.push(assetOf(node, node.type as AssetFn, tree.circuitOf(node), sort));
}

/** Kreis (auch ein Messpunkt mit Kindern); mit Gerät zusätzlich ein Messpunkt als Zähler */
function convertCircuit(
  tree: Tree,
  node: SiteNode,
  sort: number,
  known: boolean,
  result: ConvertedSite,
): void {
  const meter = known ? tree.meterId(node.id) : null;
  const limits = node.type === "circuit" ? limitsOf(node) : {};
  result.circuits.push({
    ...{ id: node.id, name: node.name, parent: tree.circuitOf(node), meter, sort },
    maxCurrent: limits.maxCurrent ?? null,
    maxPower: limits.maxPower ?? null,
  });
  if (meter) result.assets.push({ ...assetOf(node, "measurement", null, sort), id: meter });
}

function assetOf(
  node: SiteNode,
  fn: AssetFn,
  circuit: string | null,
  sort: number,
): ConvertedAsset {
  const switchable =
    fn === "storage" || node.capability === "switch@1" || node.capability === "charger@1";
  return {
    ...{ id: node.id, device: node.device ?? "", function: fn, name: node.name, circuit },
    switchable: (fn === "consumer" || fn === "storage") && switchable,
    settings: fn === "storage" ? storageSettings(node) : {},
    sort,
  };
}

function storageSettings(node: SiteNode): Record<string, unknown> {
  const value = node.settings.priorityUntilSoc;
  return typeof value === "number" ? { priorityUntilSoc: value } : {};
}

function limitsOf(node: SiteNode): CircuitSettings {
  const read = (key: string) => {
    const value = node.settings[key];
    return typeof value === "number" ? value : null;
  };
  const maxCurrent = read("maxCurrent");
  const maxPower = read("maxPower");
  return {
    ...(maxCurrent !== null && { maxCurrent }),
    ...(maxPower !== null && { maxPower }),
  };
}

function droppedOf(node: SiteNode): DroppedNode {
  const reason = node.device === undefined ? "no-device" : "unknown-device";
  return { node: node.id, type: node.type, reason };
}

/** Kinder, Vorfahren und freie Kennungen des alten Baums */
class Tree {
  private readonly byId = new Map<string, SiteNode>();
  private readonly parents = new Set<string>();
  private readonly ids: Set<string>;

  constructor(readonly nodes: readonly SiteNode[]) {
    for (const node of nodes) if (!this.byId.has(node.id)) this.byId.set(node.id, node);
    for (const node of nodes) if (node.parent !== null) this.parents.add(node.parent);
    this.ids = new Set(this.byId.keys());
  }

  /** Stromkreise und Messpunkte mit Kindern werden zu Kreisen */
  isCircuit(node: SiteNode): boolean {
    if (node.type === "circuit") return true;
    return node.type === "measurement" && this.parents.has(node.id);
  }

  /** Nächster Vorfahre, der ein Kreis wird; `null` = am Netz */
  circuitOf(node: SiteNode): string | null {
    let parent = node.parent === null ? undefined : this.byId.get(node.parent);
    for (let depth = 0; parent && depth < this.nodes.length; depth++) {
      if (this.isCircuit(parent)) return parent.id;
      parent = parent.parent === null ? undefined : this.byId.get(parent.parent);
    }
    return null;
  }

  /** `<id>-meter`, gekürzt auf 63 Zeichen und eindeutig */
  meterId(id: string): string {
    const base = `${id.slice(0, MAX_ID - 6)}-meter`;
    let candidate = base;
    for (let n = 2; this.ids.has(candidate); n++) {
      const suffix = `-${n}`;
      candidate = `${base.slice(0, MAX_ID - suffix.length)}${suffix}`;
    }
    this.ids.add(candidate);
    return candidate;
  }
}
