// Anlagenbaum aus Geräten, Stromkreisen und Netzgrenzen ableiten (rein). Regelung, Energiefluss und
// Historie arbeiten auf diesen Knoten wie auf dem früher gespeicherten Baum.
//   Netz:   Netz-Gerät (Kennung des Geräts) bzw. der reservierte Knoten `grid`, Grenzen aus dem Haus
//   Kreis:  je Stromkreis, am Elternkreis bzw. Netz, Gerät und Capability vom Zähler
//   übrige: je Gerät außer Diensten, am Kreis bzw. Netz; ein Zähler eines Kreises ist kein eigener Knoten
import { assetCapability } from "@voltgate/sdk/internal";
import type { Circuit, GridLimits, NodeType, SiteNode } from "@voltgate/sdk/schema";
import type { AssetRecord } from "../assets/asset-repo.js";

/** Netzknoten ohne Netz-Gerät */
export const GRID_NODE_ID = "grid";
/** Name des Netzknotens ohne Netz-Gerät (wie im Entwurf) */
export const GRID_NODE_NAME = "Netzanschluss";

/** Capabilities einer Verbindung; `undefined`, wenn ihr Typ fehlt (Addon nicht installiert) */
export type ProvidesLookup = (device: string) => readonly string[] | undefined;

export interface DeriveInput {
  assets: readonly AssetRecord[];
  circuits: readonly Circuit[];
  grid: GridLimits;
  provides: ProvidesLookup;
}

export function deriveNodes(input: DeriveInput): SiteNode[] {
  const { assets, circuits } = input;
  const inTree = assets.filter((asset) => asset.function !== "service");
  const gridAsset = inTree.find((asset) => asset.function === "grid");
  const meters = new Map(circuits.flatMap((c) => (c.meter ? [[c.meter, c] as const] : [])));
  const others = inTree.filter((a) => a !== gridAsset && !meters.has(a.id));
  if (!gridAsset && others.length === 0 && circuits.length === 0 && isEmpty(input.grid)) return [];
  return [gridNode(gridAsset, input), ...belowGrid(others, gridAsset?.id ?? GRID_NODE_ID, input)];
}

/** Kreise und Geräte unter dem Netz, gemischt nach `sort` */
function belowGrid(others: readonly AssetRecord[], root: string, input: DeriveInput): SiteNode[] {
  const byId = new Map(input.assets.map((asset) => [asset.id, asset]));
  return [
    ...input.circuits.map((c) => ({ sort: c.sort, node: circuitNode(c, root, byId, input) })),
    ...others.map((a) => ({ sort: a.sort, node: assetNode(a, root, input) })),
  ]
    .sort((a, b) => a.sort - b.sort)
    .map((entry) => entry.node);
}

function isEmpty(limits: GridLimits): boolean {
  return limits.maxCurrent === undefined && limits.maxPower === undefined;
}

function gridNode(asset: AssetRecord | undefined, input: DeriveInput): SiteNode {
  const settings = { ...input.grid };
  if (!asset)
    return { id: GRID_NODE_ID, type: "grid", name: GRID_NODE_NAME, parent: null, settings };
  return { ...base(asset, "grid", null, input), settings };
}

function circuitNode(
  circuit: Circuit,
  root: string,
  assets: ReadonlyMap<string, AssetRecord>,
  input: DeriveInput,
): SiteNode {
  const meter = circuit.meter === null ? undefined : assets.get(circuit.meter);
  const settings = {
    ...(circuit.maxCurrent !== null && { maxCurrent: circuit.maxCurrent }),
    ...(circuit.maxPower !== null && { maxPower: circuit.maxPower }),
  };
  const node: SiteNode = {
    ...{ id: circuit.id, type: "circuit", name: circuit.name },
    ...{ parent: circuit.parent ?? root, settings },
  };
  if (!meter) return node;
  const capability = assetCapability("measurement", false, input.provides(meter.device));
  return { ...node, device: meter.device, ...(capability !== null && { capability }) };
}

function assetNode(asset: AssetRecord, root: string, input: DeriveInput): SiteNode {
  const type = asset.function as NodeType;
  const settings = type === "storage" ? { ...asset.settings } : {};
  return { ...base(asset, type, asset.circuit ?? root, input), settings };
}

function base(
  asset: AssetRecord,
  type: NodeType,
  parent: string | null,
  input: DeriveInput,
): Omit<SiteNode, "settings"> {
  const capability = assetCapability(
    asset.function,
    asset.switchable,
    input.provides(asset.device),
  );
  return {
    ...{ id: asset.id, type, name: asset.name, parent, device: asset.device },
    ...(capability !== null && { capability }),
  };
}
