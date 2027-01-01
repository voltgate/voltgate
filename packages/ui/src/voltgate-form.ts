// Formular aus einem Settings-Schema: Gruppen, „Erweitert“ eingeklappt, `visibleIf`, Fehler pro Feld;
// leere Felder mit `generate` bekommen beim Anzeigen einen zufälligen Wert. Ja/Nein-Felder mit
// `display: "chip"` stehen als Chips in einer Zeile, `nodeRef` mit `multiple` zeigt die Auswahl als
// Pills (`voltgate-multi-select`). Mit `readonly` sind alle Felder gesperrt und es gibt kein
// `voltgate-change`; mit `compact` (z. B. Strategien im Gerätedetail) haben Zahlen −/+, Felder sind
// schmal und Gruppen ohne Rahmen.
import { checkSettingValues, isFieldVisible, type FieldError } from "@voltgate/sdk/internal";
import type { SettingField, SettingsSchema, SettingValues } from "@voltgate/sdk/schema";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import { defineElement } from "./define.js";
import {
  chipInput,
  isMasked,
  renderControl,
  showsOwnLabel,
  type ControlContext,
  type DeviceOption,
  type FormValue,
  type NodeOption,
  type Translate,
} from "./form-controls.js";
import { formStyles } from "./form-styles.js";
import { withGenerated } from "./generate.js";

export type { DeviceOption, FormValue, NodeOption, Translate } from "./form-controls.js";
export type FormErrors = Record<string, FieldError>;

export class VoltgateForm extends LitElement {
  static override properties = {
    schema: { attribute: false },
    values: { attribute: false },
    errors: { attribute: false },
    devices: { attribute: false },
    nodes: { attribute: false },
    t: { attribute: false },
    readonly: { type: Boolean, reflect: true },
    compact: { type: Boolean, reflect: true },
    current: { state: true },
  };
  static override styles = formStyles;
  declare schema: SettingsSchema;
  /** Werte vom Core (aufgelöst, Secrets maskiert) */
  declare values: Record<string, FormValue>;
  /** Fehler pro Feld, z. B. aus `details.fields` von `settings-invalid` */
  declare errors: FormErrors;
  declare devices: DeviceOption[];
  /** Knoten des Anlagenbaums für `nodeRef` */
  declare nodes: NodeOption[];
  declare t: Translate;
  /** Nur lesen: alle Felder gesperrt, keine Änderungen */
  declare readonly: boolean;
  /** Kompakt: Zahlen mit −/+, schmale Felder, Gruppen ohne Rahmen */
  declare compact: boolean;
  declare current: Record<string, FormValue>;

  constructor() {
    super();
    this.schema = { fields: [] };
    this.values = {};
    this.errors = {};
    this.devices = [];
    this.nodes = [];
    this.t = (key) => key;
    this.readonly = false;
    this.compact = false;
    this.current = {};
  }

  /** Werte für `PUT …/settings`; Secrets ohne Eingabe bleiben `{"set": true}` (unverändert) */
  get value(): Record<string, FormValue> {
    const result: Record<string, FormValue> = {};
    for (const field of this.schema.fields) {
      const value = this.current[field.key];
      if (value === undefined || (isMasked(value) && !value.set)) continue;
      result[field.key] = value;
    }
    return result;
  }

  /** Prüft wie der Core und zeigt die Fehler; `true` heißt gültig */
  validate(): boolean {
    this.errors = checkSettingValues(this.schema, this.plainValues()).errors;
    return Object.keys(this.errors).length === 0;
  }

  /** Inhalt von Schema und Werten, aus dem `current` zuletzt übernommen wurde */
  private applied = "";

  /**
   * Eingaben nur zurücksetzen, wenn sich Schema oder Werte inhaltlich ändern: Nutzer übergeben oft bei
   * jedem Rendern neue Objekte, z. B. nach einem Live-Ereignis, und das löschte sonst Eingaben
   */
  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("values") && !changed.has("schema")) return;
    const applied = JSON.stringify([this.schema, this.values]);
    if (applied === this.applied) return;
    this.applied = applied;
    this.current = withGenerated(this.schema, this.values, this.t);
  }

  override render() {
    const values = this.plainValues();
    const visible = this.schema.fields.filter((field) =>
      isFieldVisible(this.schema, field, values),
    );
    const basic = visible.filter((field) => !field.advanced);
    const advanced = visible.filter((field) => field.advanced);
    return html`${this.renderGroups(basic)}${advanced.length ? this.renderAdvanced(advanced) : nothing}`;
  }

  private renderAdvanced(fields: SettingField[]) {
    const open = fields.some((field) => this.errors[field.key]);
    return html`<details ?open=${open}>
      <summary>${this.t("core.form.advanced")}</summary>
      ${this.renderGroups(fields)}
    </details>`;
  }

  /** Felder ohne Gruppe zuerst, dann die Gruppen in der Reihenfolge des Schemas */
  private renderGroups(fields: SettingField[]) {
    const loose = fields.filter((field) => !field.group);
    const groups = (this.schema.groups ?? [])
      .map((group) => ({ group, fields: fields.filter((field) => field.group === group.id) }))
      .filter((entry) => entry.fields.length > 0);
    return html`${this.renderFields(loose)}
    ${groups.map(
      (entry) =>
        html`<fieldset data-group=${entry.group.id}>
          <legend>${this.t(entry.group.label)}</legend>
          ${this.renderFields(entry.fields)}
        </fieldset>`,
    )}`;
  }

  /** Felder in Reihenfolge; aufeinanderfolgende Chips in einer Zeile */
  private renderFields(fields: SettingField[]) {
    return chipRuns(fields).map((run) =>
      Array.isArray(run) ? this.renderChips(run) : this.renderField(run),
    );
  }

  private renderChips(fields: ChipField[]) {
    const help = fields.find((field) => field.help)?.help;
    return html`<div class="field" data-keys=${fields.map((field) => field.key).join(" ")}>
      <div class="chips" role="group">
        ${fields.map((field) => chipInput(field, this.controlContext(field)))}
      </div>
      ${help ? html`<small class="hint">${this.t(help)}</small>` : nothing}
    </div>`;
  }

  private renderField(field: SettingField) {
    const ctx = this.controlContext(field);
    const error = this.errors[field.key];
    return html`<div class="field" data-key=${field.key}>
      ${showsOwnLabel(field, this.nodes) ? nothing : this.renderLabel(field, ctx.id)}
      ${renderControl(field, ctx)}
      ${field.help ? html`<small class="hint">${this.t(field.help)}</small>` : nothing}
      ${error ? this.renderError(error) : nothing}
    </div>`;
  }

  private controlContext(field: SettingField): ControlContext {
    return {
      id: `field-${field.key}`,
      value: this.current[field.key],
      initial: this.values[field.key],
      invalid: this.errors[field.key] !== undefined,
      disabled: this.readonly,
      compact: this.compact,
      devices: this.devices,
      nodes: this.nodes,
      t: this.t,
      set: (value) => this.setValue(field.key, value),
    };
  }

  private renderLabel(field: SettingField, id: string) {
    const required = field.required ? html`<span aria-hidden="true"> *</span>` : nothing;
    return html`<label for=${id}>${this.t(field.label)}${required}</label>`;
  }

  private renderError(error: FieldError) {
    const text = this.t(`core.settings.error.${error.code}`, error.params);
    return html`<small class="error" role="alert">${text}</small>`;
  }

  /** Neuer Wert; der Fehler des Felds verschwindet, bis erneut geprüft wird */
  private setValue(key: string, value: FormValue): void {
    if (this.readonly) return;
    this.current = { ...this.current, [key]: value };
    if (this.errors[key]) this.errors = withoutKey(this.errors, key);
    this.dispatchEvent(
      new CustomEvent("voltgate-change", { detail: { key, value }, bubbles: true }),
    );
  }

  /** Werte wie beim Core: gespeicherte Secrets zählen als gesetzt */
  private plainValues(): SettingValues {
    const values: SettingValues = {};
    for (const { key } of this.schema.fields) {
      const value = this.current[key];
      if (value !== undefined) values[key] = isMasked(value) ? (value.set ? "•" : null) : value;
    }
    return values;
  }
}

type ChipField = Extract<SettingField, { type: "boolean" }>;

function isChip(field: SettingField): field is ChipField {
  return field.type === "boolean" && field.display === "chip";
}

/** Felder, aufeinanderfolgende Chips als Liste zusammengefasst */
export function chipRuns(fields: readonly SettingField[]): (SettingField | ChipField[])[] {
  const runs: (SettingField | ChipField[])[] = [];
  for (const field of fields) {
    const last = runs.at(-1);
    if (isChip(field) && Array.isArray(last)) last.push(field);
    else runs.push(isChip(field) ? [field] : field);
  }
  return runs;
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([entry]) => entry !== key));
}

defineElement("voltgate-form", VoltgateForm);
