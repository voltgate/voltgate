// Config einer Strategie für einen Zielknoten lesen, speichern und als Entwurf prüfen: Knoten
// passend zu `targets`, Werte gegen das Schema `config.<art>` geprüft, `nodeRef` nur auf vorhandene
// Knoten
import { checkSettingValues, HttpError, resolveSettings } from "@voltgate/sdk/internal";
import type {
  SettingsSchema,
  SettingValues,
  SiteNode,
  StrategyTarget,
  StrategyTargetBody,
  StrategyTargetInput,
  StrategyTargetType,
} from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";
import type { SiteService } from "../site/service.js";
import { nodeRefErrors } from "./node-refs.js";
import { targetTypeOf, type ActiveStrategy, type StrategyService } from "./strategies.js";

/** Strategie und Zielknoten einer Anfrage */
export interface TargetIds {
  addon: string;
  id: string;
  node: string;
}

export interface StrategyTargetOptions {
  strategies: StrategyService;
  site: Pick<SiteService, "get">;
  logger: CoreLogger;
}

/** Ziele der Strategien lesen und speichern */
export class StrategyTargetService {
  constructor(private readonly opts: StrategyTargetOptions) {}

  read(ids: TargetIds): StrategyTarget {
    const { strategies } = this.opts;
    const strategy = strategies.find(ids.addon, ids.id);
    const type = assertTarget(strategy, this.nodes(), ids.node);
    const schema = schemaOf(strategy, type);
    const stored = strategies.repo.get(ids.addon, ids.id, ids.node);
    return {
      ...{ addon: ids.addon, strategy: ids.id, node: ids.node, type, schema },
      enabled: stored?.enabled ?? false,
      config: resolveSettings(schema, stored?.config ?? {}),
      directive: strategies.lastDirective(strategy, ids.node),
    };
  }

  /**
   * Ersetzt die Config (nicht gesetzte Felder fallen auf den Default zurück) und meldet den Knoten
   * über `StrategyService.onChanged`; `by` ist der Urheber fürs Log
   */
  save(ids: TargetIds, body: StrategyTargetBody, by?: string): StrategyTarget {
    const { strategies, logger } = this.opts;
    const strategy = strategies.find(ids.addon, ids.id);
    const nodes = this.nodes();
    const schema = schemaOf(strategy, assertTarget(strategy, nodes, ids.node));
    const config = validConfig(schema, body.config, nodes);
    strategies.repo.save({
      ...{ addon: ids.addon, strategy: ids.id, node: ids.node },
      ...{ ...body, config },
    });
    logger.info("strategy target changed", {
      ...{ strategy: `${ids.addon}/${ids.id}`, node: ids.node, enabled: body.enabled, by },
    });
    strategies.changed(ids.node);
    return this.read(ids);
  }

  private nodes(): readonly SiteNode[] {
    return this.opts.site.get().nodes;
  }
}

/**
 * Entwurf eines Ziels für die Vorschau: geprüft wie beim Speichern (404/422), Defaults ergänzt wie
 * bei gespeicherten Zielen; `null` für `enabled: false`. Schreibt nichts.
 */
export function draftTarget(
  service: Pick<StrategyService, "find">,
  ids: TargetIds,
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
