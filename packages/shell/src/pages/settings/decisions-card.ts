// Karte „Entscheidungen (24 h)“: die letzten vier geänderten Entscheidungen, „Alle anzeigen“ führt
// zum ganzen Log unter `#/settings/decisions`
import type { DecisionEntry } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { cardStyles } from "../../card-styles.js";
import { guarded } from "../../errors.js";
import { DECISIONS_PATH } from "../../routes.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { decisionText, loadDecisions } from "./decision-text.js";

const SHOWN = 4;

interface DecisionItem {
  ts: number;
  consumer: string;
  text: string;
}

/** Neueste zuerst; je Zyklus nur die geänderten Entscheidungen */
export function latestDecisions(entries: DecisionEntry[], count = SHOWN): DecisionItem[] {
  return entries
    .flatMap((entry) =>
      entry.decisions
        .filter((decision) => decision.changed)
        .map((decision) => ({
          ts: entry.ts,
          consumer: decision.consumer,
          text: decisionText(decision),
        })),
    )
    .slice(0, count);
}

export class DecisionsCard extends LitElement {
  static override properties = { items: { state: true }, error: { state: true } };
  static override styles = [
    pageStyles,
    cardStyles,
    css`
      .time {
        flex: none;
        width: 42px;
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-hint);
      }
    `,
  ];
  declare items: DecisionItem[] | undefined;
  declare error: string;
  private names = new Map<string, string>();

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { items: undefined, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void guarded(this, async () => {
      const { log, names } = await loadDecisions();
      this.names = names;
      this.items = latestDecisions(log.entries);
    });
  }

  override render() {
    return html`<voltgate-card heading=${t("shell.control.recent")} data-testid="recent-decisions">
      <voltgate-button slot="actions" variant="link" size="sm" href="#${DECISIONS_PATH}"
        >${t("shell.control.showAll")}</voltgate-button
      >
      ${this.renderItems()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-card>`;
  }

  private renderItems() {
    if (!this.items) return html`<p class="hint">${t("shell.loading")}</p>`;
    if (this.items.length === 0) return html`<p class="hint">${t("shell.control.noDecisions")}</p>`;
    const time = (ts: number) =>
      new Date(ts).toLocaleTimeString(store.i18n.locale, { hour: "2-digit", minute: "2-digit" });
    return html`<div class="list">
      ${this.items.map(
        (item) =>
          html`<div class="li" data-consumer=${item.consumer}>
            <span class="time">${time(item.ts)}</span>
            <div class="t">
              <span class="name">${this.names.get(item.consumer) ?? item.consumer}</span>
              <small>${item.text}</small>
            </div>
          </div>`,
      )}
    </div>`;
  }
}

customElements.define("voltgate-decisions-card", DecisionsCard);
