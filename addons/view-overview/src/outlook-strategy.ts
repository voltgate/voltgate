// Abschnitt einer Strategie im Popup: Name, darunter ihr Hinweis bzw. „Kein Zeitplan“ und die
// Zeitleiste; für Verbraucher und für Speicher ohne geplanten Ladestand
import type { AssetOutlook, OutlookStrategy } from "@voltgate/sdk/schema";
import { css, html, nothing } from "lit";
import { strategyLine, timelineLabel, type TextEnv } from "./outlook-model.js";
import "./outlook-timeline.js";

export const sectionStyles = css`
  h3 {
    margin: var(--voltgate-space-4) 0 var(--voltgate-space-1);
    font-size: var(--voltgate-font-size-label);
    font-weight: var(--voltgate-font-weight-bold);
  }
  h3 + p {
    color: var(--voltgate-color-muted);
  }
  p {
    margin: 0 0 var(--voltgate-space-3);
  }
`;

export function strategySection(outlook: AssetOutlook, strategy: OutlookStrategy, env: TextEnv) {
  const line = strategyLine(strategy, env.t);
  return html`<section data-testid="outlook-strategy" data-key=${strategy.key}>
    <h3>${env.t(strategy.name)}</h3>
    ${line ? html`<p>${line}</p>` : nothing}
    ${strategy.slots.length > 0 ? timeline(outlook, strategy, env) : nothing}
  </section>`;
}

function timeline(outlook: AssetOutlook, strategy: OutlookStrategy, env: TextEnv) {
  return html`<view-overview-outlook-timeline
    .from=${outlook.from}
    .to=${outlook.to}
    .slots=${strategy.slots}
    timezone=${env.timezone}
    label=${timelineLabel(strategy, env)}
    now-label=${env.t("view-overview.outlook.now")}
  ></view-overview-outlook-timeline>`;
}
