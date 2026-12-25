// Prozessabbild für Tests von Strategien: Werte als `{"<capability>/<key>": wert}` mit Qualität `good`
import type { NodeType } from "../schema/site.js";
import type {
  ImageConsumer,
  ImageNode,
  ImageReading,
  ImageSlot,
  StrategyImage,
} from "../schema/strategy.js";

export interface TestNodeInput {
  id: string;
  type?: NodeType;
  parent?: string | null;
  /** z. B. `{ "battery@1/soc": 55 }`; ein `ImageReading` setzt Qualität und Zeit selbst */
  readings?: Record<string, unknown>;
  /** Nur Speicher: Einstellungen wie `ImageNode.settings`, z. B. `{ holdWhile: ["wallbox"] }` */
  settings?: Record<string, unknown>;
}

export interface TestImageInput {
  ts?: number;
  timezone?: string;
  dryRun?: boolean;
  nodes?: TestNodeInput[];
  consumers?: (Partial<ImageConsumer> & { id: string })[];
  /** Preise in ct/kWh */
  tariff?: ImageSlot[] | null;
  forecast?: ImageSlot[] | null;
}

export function testStrategyImage(input: TestImageInput = {}): StrategyImage {
  const ts = input.ts ?? 0;
  return {
    ...{ ts, timezone: input.timezone ?? "Europe/Berlin", dryRun: input.dryRun ?? false },
    nodes: (input.nodes ?? []).map((node) => testNode(node, ts)),
    consumers: (input.consumers ?? []).map(testConsumer),
    tariff: input.tariff ? { slots: input.tariff, currency: "EUR" } : null,
    forecast: input.forecast ? { slots: input.forecast, remainingToday: null } : null,
  };
}

function testNode(node: TestNodeInput, ts: number): ImageNode {
  const readings: Record<string, ImageReading> = {};
  for (const [key, value] of Object.entries(node.readings ?? {})) {
    readings[key] = isReading(value) ? value : { value, quality: "good", ts };
  }
  const { id, type = "consumer", parent = null } = node;
  const base = { id, type, name: id, parent, capability: null, readings };
  return node.settings ? { ...base, settings: node.settings } : base;
}

function isReading(value: unknown): value is ImageReading {
  return typeof value === "object" && value !== null && "quality" in value && "ts" in value;
}

function testConsumer(consumer: Partial<ImageConsumer> & { id: string }): ImageConsumer {
  const base = { kind: "switch", priority: 1, mode: "smart", on: false, power: 0 } as const;
  return { ...base, reachable: true, ...consumer };
}
