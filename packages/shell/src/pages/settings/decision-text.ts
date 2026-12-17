// Texte des Entscheidungs-Logs, gemeinsam für die Karte „Entscheidungen“ und die ganze Liste
import type { Decision, DecisionList, Site } from "@voltgate/sdk/schema";
import { api } from "../../api.js";
import { t } from "../../store.js";

/** „Ein 6 A – Überschuss reicht“ */
export function decisionText(decision: Decision): string {
  const action = t(`core.control.mode.${decision.action}`);
  const value = decision.value === undefined ? "" : ` ${decision.value} A`;
  return `${action}${value} – ${t(decision.reason.key, decision.reason.params)}`;
}

/** Log (optional für einen Verbraucher) und Namen aller Knoten der Anlage */
export async function loadDecisions(
  consumer = "",
): Promise<{ log: DecisionList; names: Map<string, string>; site: Site }> {
  const query = consumer ? `?consumer=${encodeURIComponent(consumer)}` : "";
  const [log, site] = await Promise.all([
    api<DecisionList>(`/api/v1/control/decisions${query}`),
    api<Site>("/api/v1/site"),
  ]);
  return { log, names: new Map(site.nodes.map((node) => [node.id, node.name])), site };
}
