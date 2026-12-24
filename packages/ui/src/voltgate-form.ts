// Formular aus einem Settings-Schema: Gruppen, „Erweitert“ eingeklappt, `visibleIf`, Fehler pro Feld;
// leere Felder mit `generate` bekommen beim Anzeigen einen zufälligen Wert. Mit `readonly` sind alle
// Felder gesperrt und es gibt kein `voltgate-change`.
import { checkSettingValues, isFieldVisible, type FieldError } from "@voltgate/sdk/internal";
import type { SettingField, SettingsSchema, SettingValues } from "@voltgate/sdk/schema";
import { html, LitElement, nothing, type PropertyValues } from "lit";
import { defineElement } from "./define.js";
import {
  isMasked,
  renderControl,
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
    return html`${loose.map((field) => this.renderField(field))}
    ${groups.map(
      (entry) =>
        html`<fieldset data-group=${entry.group.id}>
          <legend>${this.t(entry.group.label)}</legend>
          ${entry.fields.map((field) => this.renderField(field))}
        </fieldset>`,
    )}`;
  }

  private renderField(field: SettingField) {
    const id = `field-${field.key}`;
    const error = this.errors[field.key];
    return html`<div class="field" data-key=${field.key}>
      ${field.type === "boolean" ? nothing : this.renderLabel(field, id)}
      ${renderControl(field, {
        id,
        value: this.current[field.key],
        initial: this.values[field.key],
        invalid: error !== undefined,
        disabled: this.readonly,
        devices: this.devices,
        nodes: this.nodes,
        t: this.t,
        set: (value) => this.setValue(field.key, value),
      })}
      ${field.help ? html`<small class="hint">${this.t(field.help)}</small>` : nothing}
      ${error ? this.renderError(error) : nothing}
    </div>`;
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
    for (const [key, value] of Object.entries(this.current)) {
      values[key] = isMasked(value) ? (value.set ? "•" : null) : value;
    }
    return values;
  }
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([entry]) => entry !== key));
}

defineElement("voltgate-form", VoltgateForm);
