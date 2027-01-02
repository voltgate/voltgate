// Felder der Vergütung für Einspeisung im Dialog „Netzanschluss bearbeiten“: Satz von Anfang an, weitere
// Sätze ab einem Datum und der Hinweis. Eine Funktion statt eines Elements: Die Felder müssen im
// `<form>` des Dialogs liegen, sonst speichert Enter nicht.
import { css, html, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { repeat } from "lit/directives/repeat.js";
import { t } from "../../store.js";
import {
  type FeedInDraft,
  type FeedInField,
  type FeedInRow,
  MAX_FEED_IN,
  MAX_FEED_IN_PRICE,
} from "./house-model.js";

interface FieldProps {
  name: string;
  type: "number" | "date";
  label: string;
  field: FeedInField;
  set: (field: FeedInField) => void;
}

export const feedInStyles = css`
  fieldset {
    display: grid;
    gap: var(--voltgate-space-3);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0;
    margin-bottom: var(--voltgate-space-2);
    font-weight: 600;
  }
  .rate {
    display: grid;
    grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) auto;
    gap: var(--voltgate-space-2);
    align-items: end;
  }
  .rate input {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
  }
  .rate button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: var(--voltgate-radius-control);
    background: none;
    color: var(--voltgate-color-muted);
    cursor: pointer;
  }
  .rate button:focus-visible {
    outline: 3px solid var(--voltgate-color-focus-ring);
  }
  fieldset voltgate-button {
    justify-self: start;
  }
`;

const EMPTY: FeedInField = { text: "", badInput: false };

/** `live`: Bei einem Tippfehler ist der Wert des Feldes leer, sein Text darf beim Rendern nicht verschwinden */
function renderField({ name, type, label, field, set }: FieldProps) {
  const onInput = (event: Event) => {
    const input = event.target as HTMLInputElement;
    set({ text: input.value, badInput: input.validity.badInput });
  };
  const number = type === "number";
  return html`<label
    >${label}
    <input
      name=${name}
      type=${type}
      min=${number ? 0 : nothing}
      max=${number ? MAX_FEED_IN_PRICE : nothing}
      step="any"
      .value=${live(field.text)}
      @input=${onInput}
  /></label>`;
}

function renderRow(row: FeedInRow, change: (part: Partial<FeedInRow>) => void, remove: () => void) {
  return html`<div class="rate" data-rate=${row.id}>
    ${renderField({
      ...{ name: "feedInFrom", type: "date", label: t("shell.house.circuit.feedInFrom") },
      ...{ field: row.from, set: (from) => change({ from }) },
    })}
    ${renderField({
      ...{ name: "feedInPrice", type: "number", label: t("shell.house.circuit.feedInPrice") },
      ...{ field: row.price, set: (price) => change({ price }) },
    })}
    <button type="button" aria-label=${t("shell.house.circuit.feedInRemove")} @click=${remove}>
      <voltgate-icon name="x" size="16"></voltgate-icon>
    </button>
  </div>`;
}

function renderRows(rows: readonly FeedInRow[], onRows: (rows: FeedInRow[]) => void) {
  const change = (id: number, part: Partial<FeedInRow>) =>
    onRows(rows.map((row) => (row.id === id ? { ...row, ...part } : row)));
  const remove = (id: number) => onRows(rows.filter((row) => row.id !== id));
  return repeat(
    rows,
    (row) => row.id,
    (row) =>
      renderRow(
        row,
        (part) => change(row.id, part),
        () => remove(row.id),
      ),
  );
}

/** Leere Zeile mit einer Kennung, die es noch nicht gibt */
function withNewRow(rows: readonly FeedInRow[]): FeedInRow[] {
  const id = Math.max(0, ...rows.map((row) => row.id)) + 1;
  return [...rows, { id, from: EMPTY, price: EMPTY }];
}

function renderAdd(rows: readonly FeedInRow[], onRows: (rows: FeedInRow[]) => void) {
  return html`<voltgate-button
    variant="link"
    size="sm"
    icon="plus"
    ?disabled=${rows.length + 1 >= MAX_FEED_IN}
    @click=${() => onRows(withNewRow(rows))}
    >${t("shell.house.circuit.feedInAdd")}</voltgate-button
  >`;
}

/** Alle Felder der Vergütung; `onChange` bekommt den ganzen neuen Entwurf */
export function feedInFields(draft: FeedInDraft, onChange: (draft: FeedInDraft) => void) {
  const onRows = (rows: FeedInRow[]) => onChange({ ...draft, rows });
  return html`<fieldset data-testid="feed-in">
    <legend>${t("shell.house.circuit.feedIn")}</legend>
    ${renderField({
      ...{ name: "feedInStart", type: "number", label: t("shell.house.circuit.feedInStart") },
      ...{ field: draft.start, set: (start) => onChange({ ...draft, start }) },
    })}
    ${renderRows(draft.rows, onRows)} ${renderAdd(draft.rows, onRows)}
    <p class="hint">${t("shell.house.circuit.feedInHint")}</p>
  </fieldset>`;
}
