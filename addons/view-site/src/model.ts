// Modell des Baum-Editors ohne DOM: Kennungen, Formular-Schema pro Knoten, Übernehmen, Löschen, Sortieren
import {
  NODE_CAPABILITIES,
  type DeviceInfo,
  type NodeType,
  type SettingField,
  type SettingsSchema,
  type SettingValue,
  type SiteNode,
} from "@voltgate/sdk/schema";

const NODE_TYPES: NodeType[] = ["producer", "storage", "consumer", "measurement", "circuit"];
const CONTAINERS = new Set<NodeType>(["grid", "circuit", "measurement"]);

export type FormValues = Record<string, SettingValue | { set: boolean }>;

export function isContainer(node: SiteNode): boolean {
  return CONTAINERS.has(node.type);
}

/** Kennung aus dem Namen, eindeutig in `taken` (`Wärmepumpe` → `waermepumpe`, `waermepumpe-2`) */
export function nodeId(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/ä/g, "ae")
      .replace(/ö/g, "oe")
      .replace(/ü/g, "ue")
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "knoten";
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
  return id;
}

/** Der Knoten und alle darunter (kann nicht sein eigener Elternknoten werden) */
export function subtree(nodes: readonly SiteNode[], id: string): Set<string> {
  const ids = new Set([id]);
  let grown = true;
  while (grown) {
    const before = ids.size;
    for (const node of nodes) if (node.parent !== null && ids.has(node.parent)) ids.add(node.id);
    grown = ids.size > before;
  }
  return ids;
}

/** Felder des Formulars; `deviceRef` filtert nach der gewählten (oder ersten) Capability */
export function nodeSchema(draft: SiteNode, nodes: readonly SiteNode[]): SettingsSchema {
  const capabilities = NODE_CAPABILITIES[draft.type];
  const capability = draft.capability ?? capabilities[0] ?? "meter.power@1";
  const fields: SettingField[] = [
    { type: "string", key: "name", label: "view-site.field.name", required: true, maxLength: 80 },
    ...placementFields(draft, nodes),
    {
      type: "select",
      key: "capability",
      label: "view-site.field.capability",
      options: capabilities.map((id) => ({ value: id, label: `core.capability.${id}` })),
    },
    { type: "deviceRef", key: "device", label: "view-site.field.device", capability },
    ...settingsFields(draft.type),
  ];
  return { fields };
}

/** Typ und Elternknoten; das Netz bleibt Wurzel */
function placementFields(draft: SiteNode, nodes: readonly SiteNode[]): SettingField[] {
  if (draft.type === "grid") return [];
  const excluded = subtree(nodes, draft.id);
  const parents = nodes.filter((node) => isContainer(node) && !excluded.has(node.id));
  return [
    requiredSelect(
      "type",
      NODE_TYPES.map((type) => ({ value: type, label: `view-site.type.${type}` })),
    ),
    requiredSelect(
      "parent",
      parents.map((node) => ({ value: node.id, label: node.name })),
    ),
  ];
}

function requiredSelect(key: string, options: { value: string; label: string }[]): SettingField {
  return { type: "select", key, label: `view-site.field.${key}`, required: true, options };
}

const NUMBER = { type: "number", min: 0, step: 1 } as const;

/** Settings der Knotenarten: Grenzen eines Stromkreises, Vorrang der Batterie */
/** Grenzen von Stromkreis und Netzanschluss (Hauptsicherung) */
const LIMIT_FIELDS: SettingField[] = [
  { ...NUMBER, key: "maxCurrent", label: "view-site.field.maxCurrent", unit: "A", max: 1000 },
  { ...NUMBER, key: "maxPower", label: "view-site.field.maxPower", unit: "W", max: 1_000_000 },
];

const SETTINGS_FIELDS: Partial<Record<NodeType, SettingField[]>> = {
  grid: LIMIT_FIELDS,
  circuit: LIMIT_FIELDS,
  storage: [
    {
      ...{ ...NUMBER, key: "priorityUntilSoc", label: "view-site.field.priorityUntilSoc" },
      ...{ unit: "%", max: 100, help: "view-site.help.priorityUntilSoc" },
    },
  ],
};

function settingsFields(type: NodeType): SettingField[] {
  return SETTINGS_FIELDS[type] ?? [];
}

export interface NodeForm {
  schema: SettingsSchema;
  values: FormValues;
}

/** Schema und Werte des Formulars; nur Werte der Felder im Schema (sonst schlägt die Prüfung fehl) */
export function nodeForm(draft: SiteNode, nodes: readonly SiteNode[]): NodeForm {
  const schema = nodeSchema(draft, nodes);
  const all = draftValues(draft);
  const keys = new Set(schema.fields.map((field) => field.key));
  const values = Object.fromEntries(Object.entries(all).filter(([key]) => keys.has(key)));
  return { schema, values };
}

/** Formularwerte eines Knotens */
export function draftValues(draft: SiteNode): FormValues {
  const values: FormValues = { name: draft.name, type: draft.type, parent: draft.parent };
  values.capability = draft.capability ?? NODE_CAPABILITIES[draft.type][0] ?? null;
  values.device = draft.device ?? null;
  for (const { key } of settingsFields(draft.type)) {
    const value = draft.settings[key];
    if (typeof value === "number") values[key] = value;
  }
  return values;
}

/** Formularwerte in den Knoten übernehmen; eine unpassende Capability fällt weg */
export function applyValues(draft: SiteNode, values: FormValues): SiteNode {
  const text = (key: string) => {
    const value = values[key];
    return typeof value === "string" ? value : undefined;
  };
  const type = (text("type") ?? draft.type) as NodeType;
  const capability = text("capability");
  const allowed = capability !== undefined && NODE_CAPABILITIES[type].includes(capability);
  const device = text("device");
  const node: SiteNode = {
    id: draft.id,
    type,
    name: text("name") ?? draft.name,
    parent: type === "grid" ? null : (text("parent") ?? draft.parent),
    settings: nodeSettings(type, values),
  };
  if (device !== undefined)
    Object.assign(node, { device, capability: allowed ? capability : NODE_CAPABILITIES[type][0] });
  return node;
}

/** Gesetzte Zahlen der Knotenart; Grenzen (Stromkreis, Netzanschluss) nur über 0 */
function nodeSettings(type: NodeType, values: FormValues): Record<string, number> {
  const settings: Record<string, number> = {};
  const minimum = type === "storage" ? 0 : Number.MIN_VALUE;
  for (const { key } of settingsFields(type)) {
    const value = values[key];
    if (typeof value === "number" && value >= minimum) settings[key] = value;
  }
  return settings;
}

/** Ersetzt bzw. ergänzt den Knoten */
export function upsert(nodes: readonly SiteNode[], node: SiteNode): SiteNode[] {
  const index = nodes.findIndex((each) => each.id === node.id);
  return index === -1 ? [...nodes, node] : nodes.map((each, i) => (i === index ? node : each));
}

/** Entfernt den Knoten; seine Kinder hängen danach an seinem Elternknoten */
export function removeNode(nodes: readonly SiteNode[], id: string): SiteNode[] {
  const removed = nodes.find((node) => node.id === id);
  if (!removed) return [...nodes];
  return nodes
    .filter((node) => node.id !== id)
    .map((node) => (node.parent === id ? { ...node, parent: removed.parent } : node));
}

/** Geschwister in der neuen Reihenfolge, alle anderen Knoten bleiben an ihrer Stelle */
export function reorder(nodes: readonly SiteNode[], order: readonly string[]): SiteNode[] {
  const queue = order
    .map((id) => nodes.find((node) => node.id === id))
    .filter((n) => n !== undefined);
  const ids = new Set(order);
  return nodes.map((node) => (ids.has(node.id) ? (queue.shift() ?? node) : node));
}

/** Auswahl für `deviceRef`: alle Geräte mit ihren Capabilities */
export function deviceOptions(devices: readonly DeviceInfo[]) {
  return devices.map((device) => ({
    value: device.id,
    label: device.name,
    provides: device.provides,
  }));
}
