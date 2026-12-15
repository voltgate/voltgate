// Strategien aktiver Addons: Liste mit globaler Reihenfolge, Config pro Zielknoten und pro Zyklus
// `strategy.evaluate` an alle laufenden Strategien parallel (Timeout 2 s). Vorgaben werden geprüft
// und pro Ziel arbitriert; eine Strategie ohne rechtzeitige Antwort hat in diesem Zyklus keine.
import type { Clock, TimerHandle } from "@voltgate/sdk";
import { errorMessage, HttpError, realFloor, resolveSettings } from "@voltgate/sdk/internal";
import type {
  AppliedDirective,
  DatapointEntry,
  Directive,
  ImageConsumer,
  SiteNode,
  StrategyDef,
  StrategyEvaluateResult,
  StrategyInfo,
  StrategyTargetInput,
  StrategyTargetType,
} from "@voltgate/sdk/schema";
import type { AddonManager } from "../addons/manager.js";
import type { CoreLogger } from "../logger.js";
import { arbitrate, checkDirective, type Candidate, type StrategyRef } from "./directives.js";
import type { ProcessImage } from "./process-image.js";
import { strategyImage } from "./strategy-image.js";
import type { StrategyRepo } from "./strategy-repo.js";

/** Antwortzeit einer Strategie pro Zyklus */
export const STRATEGY_TIMEOUT_MS = 2000;

export interface StrategyServiceOptions {
  addons: Pick<AddonManager, "store" | "host">;
  repo: StrategyRepo;
  clock: Clock;
  logger: CoreLogger;
  timezone: () => string;
  /** Datenpunkte einer anlagenweiten Capability (Tarif, Prognose) */
  siteWide: (capability: string) => DatapointEntry[];
}

/** Was der Regelzyklus für die Auswertung liefert */
export interface CollectInput {
  nodes: readonly SiteNode[];
  image: ProcessImage;
  consumers: ImageConsumer[];
  dryRun: boolean;
}

export interface ActiveStrategy {
  ref: StrategyRef;
  def: StrategyDef;
}

export class StrategyService {
  /** Gültige Vorgaben je Strategie (`<addon>/<id>`) im letzten Zyklus */
  private readonly last = new Map<string, Directive[]>();
  /** Zuletzt geloggtes Problem je Strategie bzw. Vorgabe (nur Wechsel werden geloggt) */
  private readonly problems = new Map<string, string>();

  constructor(private readonly opts: StrategyServiceOptions) {}

  get repo(): StrategyRepo {
    return this.opts.repo;
  }

  /** Strategien aktiver Addons in Prioritätsreihenfolge */
  active(): ActiveStrategy[] {
    const defs = this.opts.addons.store
      .list()
      .filter((addon) => addon.enabled)
      .flatMap((addon) => (addon.manifest.strategies ?? []).map((def) => ({ addon, def })));
    const rank = rankOf(this.opts.repo.order());
    return defs
      .map(({ addon, def }) => ({ key: `${addon.manifest.id}/${def.id}`, def }))
      .sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key))
      .map(({ key, def }, index) => ({ def, ref: refOf(key, def, index + 1) }));
  }

  list(nodes: readonly SiteNode[]): StrategyInfo[] {
    return this.active().map((strategy) => this.info(strategy, nodes));
  }

  /** Neue Reihenfolge; alle genannten Strategien müssen aktiv sein */
  setOrder(order: readonly string[]): void {
    const known = new Set(this.active().map(({ ref }) => keyOf(ref)));
    const unknown = order.find((key) => !known.has(key));
    if (unknown !== undefined) throw strategyNotFound(unknown);
    this.opts.repo.setOrder(order);
    this.opts.logger.info("strategy order changed", { order: order.join(",") });
  }

  /** Strategie nach `<addon>/<id>`, sonst 404 */
  find(addon: string, id: string): ActiveStrategy {
    const found = this.active().find(({ ref }) => ref.addon === addon && ref.id === id);
    if (!found) throw strategyNotFound(`${addon}/${id}`);
    return found;
  }

  lastDirective(strategy: ActiveStrategy, node: string): Directive | null {
    return this.last.get(keyOf(strategy.ref))?.find((d) => d.target === node) ?? null;
  }

  /** Speicher, die Ziel einer aktiven Strategie sind (ohne Vorgabe gilt dort `normal`) */
  storageTargets(nodes: readonly SiteNode[]): Set<string> {
    const targets = this.active().flatMap((strategy) => targetsOf(strategy, this.opts.repo, nodes));
    return new Set(targets.filter((t) => t.type === "storage").map((t) => t.node));
  }

  /** Vorgaben aller laufenden Strategien, geprüft und arbitriert */
  async collect(input: CollectInput): Promise<AppliedDirective[]> {
    const running = this.active().filter(({ ref }) => this.opts.addons.host.isRunning(ref.addon));
    const image = strategyImage({
      ...{ nodes: input.nodes, image: input.image, consumers: input.consumers },
      ...{ siteWide: this.opts.siteWide, timezone: this.opts.timezone(), dryRun: input.dryRun },
    });
    const results = await Promise.all(
      running.map((strategy) => this.evaluate(strategy, input, image)),
    );
    return arbitrate(results.flat());
  }

  private info(strategy: ActiveStrategy, nodes: readonly SiteNode[]): StrategyInfo {
    const { ref, def } = strategy;
    return {
      ...{ key: keyOf(ref), addon: ref.addon, id: ref.id, name: def.name },
      ...{ description: def.description ?? null, uses: def.uses, targets: def.targets },
      ...{ config: def.config ?? {}, priority: ref.priority },
      running: this.opts.addons.host.isRunning(ref.addon),
      enabledTargets: targetsOf(strategy, this.opts.repo, nodes).map((t) => t.node),
    };
  }

  /** Fehlergrenze einer Strategie: Fehler und Timeout kosten nur ihre Vorgaben in diesem Zyklus */
  private async evaluate(
    strategy: ActiveStrategy,
    input: CollectInput,
    image: ReturnType<typeof strategyImage>,
  ): Promise<Candidate[]> {
    const key = keyOf(strategy.ref);
    const targets = targetsOf(strategy, this.opts.repo, input.nodes);
    if (targets.length === 0) return (this.last.set(key, []), []);
    try {
      const params = { strategy: strategy.ref.id, image, targets, now: image.ts };
      const result = await this.call(strategy.ref.addon, params);
      this.report(key, null);
      return this.accept(strategy, result, targets, input);
    } catch (err) {
      this.last.set(key, []);
      this.report(key, errorMessage(err));
      return [];
    }
  }

  /** RPC mit eigenem Timeout (mindestens 1 s echte Zeit im Zeitraffer) */
  private async call(addon: string, params: object): Promise<StrategyEvaluateResult> {
    const { clock, addons } = this.opts;
    const ms = realFloor(clock, STRATEGY_TIMEOUT_MS);
    const request = addons.host.call<StrategyEvaluateResult>(
      addon,
      "strategy.evaluate",
      params,
      ms,
    );
    let timer: TimerHandle | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = clock.setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
    });
    try {
      return await Promise.race([request, timeout]);
    } finally {
      timer?.cancel();
    }
  }

  private accept(
    strategy: ActiveStrategy,
    result: StrategyEvaluateResult,
    targets: StrategyTargetInput[],
    input: CollectInput,
  ): Candidate[] {
    const raw = Array.isArray(result?.directives) ? result.directives : [];
    const check = checkContext(targets, input);
    const valid: Directive[] = [];
    for (const each of raw) {
      const checked = checkDirective(each, strategy.ref, check);
      if (checked.ok) valid.push(checked.directive);
      else this.reject(strategy.ref, checked.problem);
    }
    this.last.set(keyOf(strategy.ref), valid);
    return valid.map((directive) => ({ ref: strategy.ref, directive }));
  }

  /** Fehler bzw. Erholung einer Strategie loggen, jeweils nur beim Wechsel */
  private report(key: string, problem: string | null): void {
    const before = this.problems.get(key) ?? null;
    if (before === problem) return;
    if (problem === null) {
      this.problems.delete(key);
      this.opts.logger.info("strategy recovered", { strategy: key });
    } else {
      this.problems.set(key, problem);
      this.opts.logger.warn("strategy failed", { strategy: key, error: problem });
    }
  }

  private reject(ref: StrategyRef, problem: string): void {
    const key = `${keyOf(ref)}#${problem}`;
    if (this.problems.has(key)) return;
    this.problems.set(key, problem);
    this.opts.logger.warn("directive rejected", { strategy: keyOf(ref), problem });
  }
}

/** Aktive Ziele einer Strategie: Knoten existiert mit passender Art, Config mit Defaults */
export function targetsOf(
  strategy: ActiveStrategy,
  repo: StrategyRepo,
  nodes: readonly SiteNode[],
): StrategyTargetInput[] {
  const { ref, def } = strategy;
  return repo
    .list()
    .filter((t) => t.addon === ref.addon && t.strategy === ref.id && t.enabled)
    .flatMap((t) => {
      const type = targetTypeOf(nodes.find((node) => node.id === t.node));
      if (!type || !def.targets.includes(type)) return [];
      const schema = def.config?.[type] ?? { fields: [] };
      return [{ node: t.node, type, config: resolveSettings(schema, t.config) }];
    });
}

/** Art eines Knotens als Ziel; `null`, wenn er keins sein kann */
export function targetTypeOf(node: SiteNode | undefined): StrategyTargetType | null {
  if (node?.type === "consumer") return "consumer";
  return node?.type === "storage" ? "storage" : null;
}

function rankOf(order: readonly string[]): (key: string) => number {
  return (key) => {
    const index = order.indexOf(key);
    return index === -1 ? order.length : index;
  };
}

function refOf(key: string, def: StrategyDef, priority: number): StrategyRef {
  const addon = key.slice(0, key.indexOf("/"));
  return { addon, id: def.id, name: def.name, priority };
}

export function keyOf(ref: Pick<StrategyRef, "addon" | "id">): string {
  return `${ref.addon}/${ref.id}`;
}

export function strategyNotFound(key: string): HttpError {
  return new HttpError(404, "strategy-not-found", `Strategy ${key} not found`, { strategy: key });
}

/** Prüfkontext der Vorgaben: Zeit und Abbild des Zyklus, Knoten, Ziele der Strategie */
function checkContext(targets: StrategyTargetInput[], input: CollectInput) {
  return {
    ...{ now: input.image.ts, image: input.image },
    nodes: new Map(input.nodes.map((node) => [node.id, node])),
    targets: new Set(targets.map((target) => target.node)),
  };
}
