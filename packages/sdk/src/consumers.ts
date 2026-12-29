// Verbraucher aus dem WS-Thema `consumers`, rein für Shell und Views (→ ADR-006)
import type { ConsumerStatus } from "./schema/control.js";

/** Geregelte Verbraucher nach Priorität, ohne nur gemessene (`meter`) */
export function controlledConsumers(consumers: readonly ConsumerStatus[]): ConsumerStatus[] {
  return consumers.filter((each) => each.kind !== "meter").sort((a, b) => a.priority - b.priority);
}
