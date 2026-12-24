// Config einer Strategie für einen Zielknoten lesen, speichern und als Entwurf prüfen: Knoten
// passend zu `targets`, Werte gegen das Schema `config.<art>` geprüft, `nodeRef` nur auf vorhandene
// Knoten
import {
  checkSettingValues,
  HttpError,
  resolveSettings,
  type FieldError,
} from "@voltgate/sdk/internal";
import type {
  SettingsSchema,
  SettingValues,
  SiteNode,
  StrategyTarget,
  StrategyTargetBody,
  StrategyTargetInput,
  StrategyTargetType,
} from "@voltgate/sdk/schema";
import { targetTypeOf, type ActiveStrategy, type StrategyService } from "./strategies.js";

export function readTarget(
  service: StrategyService,
  ids: { addon: string; id: string; node: string },
  nodes: readonly SiteNode[],
): StrategyTarget {
  const strategy = service.find(ids.addon, ids.id);
  const type = assertTarget(strategy, nodes, ids.node);
  const schema = schemaOf(strategy, type);
  const stored = service.repo.get(ids.addon, ids.id, ids.node);
  return {
    ...{ addon: ids.addon, strategy: ids.id, node: ids.node, type, schema },
    enabled: stored?.enabled ?? false,
    config: resolveSettings(schema, stored?.config ?? {}),
    directive: service.lastDirective(strategy, ids.node),
  };
}

/** Ersetzt die Config (nicht gesetzte Felder fallen auf den Default zurück) */
export function saveTarget(
  service: StrategyService,
  ids: { addon: string; id: string; node: string },
  body: StrategyTargetBody,
  nodes: readonly SiteNode[],
): StrategyTarget {
  const strategy = service.find(ids.addon, ids.id);
  const type = assertTarget(strategy, nodes, ids.node);
  const config = validConfig(schemaOf(strategy, type), body.config, nodes);
  service.repo.save({ addon: ids.addon, strategy: ids.id, node: ids.node, ...body, config });
  return readTarget(service, ids, nodes);
}

/**
 * Entwurf eines Ziels für die Vorschau: geprüft wie beim Speichern (404/422), Defaults ergänzt wie
 * bei gespeicherten Zielen; `null` für `enabled: false`. Schreibt nichts.
 */
export function draftTarget(
  service: Pick<StrategyService, "find">,
  ids: { addon: string; id: string; node: string },
  body: StrategyTargetBody,
  nodes: readonly SiteNode[],
): StrategyTargetInput | null {
  const strategy = service.find(ids.addon, ids.id);
  const type = assertTarget(strategy, nodes, ids.node);
  const schema = schemaOf(strategy, type);
  const config = validConfig(schema, body.config, nodes);
  return body.enabled ? { node: ids.node, type, config: resolveSettings(schema, config) } : null;
}

function schemaOf(strategy: ActiveStrategy, type: StrategyTargetType): SettingsSchema {
  return strategy.def.config?.[type] ?? { fields: [] };
}

/** Art des Zielknotens; 404 ohne Knoten, 422, wenn die Strategie ihn nicht steuern kann */
function assertTarget(
  strategy: ActiveStrategy,
  nodes: readonly SiteNode[],
  id: string,
): StrategyTargetType {
  const node = nodes.find((each) => each.id === id);
  if (!node) throw new HttpError(404, "node-not-found", `Node ${id} not found`, { node: id });
  const type = targetTypeOf(node);
  if (type && strategy.def.targets.includes(type)) return type;
  throw new HttpError(422, "strategy-target-invalid", `Strategy cannot target ${node.type} ${id}`, {
    node: id,
    targets: strategy.def.targets,
  });
}

/** Prüft wie Addon-Settings; 422 `settings-invalid` mit Fehlern pro Feld */
function validConfig(
  schema: SettingsSchema,
  input: SettingValues,
  nodes: readonly SiteNode[],
): SettingValues {
  const check = checkSettingValues(schema, input);
  const errors = { ...nodeRefErrors(schema, check.values, nodes), ...check.errors };
  const keys = Object.keys(errors);
  if (keys.length === 0) return check.values;
  throw new HttpError(422, "settings-invalid", `Invalid settings: ${keys.join(", ")}`, {
    fields: errors,
  });
}

/** `nodeRef`: jede ID muss ein Knoten des geforderten Typs sein */
function nodeRefErrors(
  schema: SettingsSchema,
  values: SettingValues,
  nodes: readonly SiteNode[],
): Record<string, FieldError> {
  const errors: Record<string, FieldError> = {};
  for (const field of schema.fields) {
    if (field.type !== "nodeRef" || values[field.key] === undefined) continue;
    const value = values[field.key];
    const ids = Array.isArray(value) ? value : [value];
    const known = (id: unknown) => nodes.some((n) => n.id === id && n.type === field.nodeType);
    if (!ids.every(known)) errors[field.key] = { code: "option" };
  }
  return errors;
}
