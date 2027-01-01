// Eingabeelemente pro Feldtyp des Settings-Schemas; Werte gehen über `ctx.set` zurück ans Formular
import type { GenerateOption, SettingField, SettingValue } from "@voltgate/sdk/schema";
import { html, nothing, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { live } from "lit/directives/live.js";
import { generatedValue } from "./generate.js";
import "./voltgate-icon.js";
import "./voltgate-multi-select.js";
import "./voltgate-toggle.js";

export type Translate = (key: string, params?: Record<string, string | number>) => string;

/** Wert eines Felds im Formular; Secrets kommen vom Core maskiert als `{set}` */
export type FormValue = SettingValue | { set: boolean };

/** Auswahlliste; Geräte für `deviceRef` nennen ihre Capabilities in `provides` */
export interface DeviceOption {
  value: string;
  label: string;
  provides?: readonly string[];
}

/** Knoten des Anlagenbaums für `nodeRef` */
export interface NodeOption {
  value: string;
  label: string;
  type: string;
}

export interface ControlContext {
  id: string;
  value: FormValue | undefined;
  /** Wert beim Laden; bei Secrets entscheidet er über „unverändert“ */
  initial: FormValue | undefined;
  invalid: boolean;
  /** Nur lesen: Felder gesperrt, keine Änderung */
  disabled?: boolean;
  /** Kompakt: Zahlen mit −/+ und schmalem Feld */
  compact?: boolean;
  devices: DeviceOption[];
  nodes: NodeOption[];
  t: Translate;
  set: (value: FormValue) => void;
}

type FieldOf<T extends SettingField["type"]> = Extract<SettingField, { type: T }>;
type Control<F> = (field: F, ctx: ControlContext) => TemplateResult;

const CONTROLS: { [T in SettingField["type"]]: Control<FieldOf<T>> } = {
  string: (field, ctx) =>
    field.generate
      ? generatedInput(field.generate, ctx, field.maxLength)
      : textInput(ctx, { maxLength: field.maxLength }),
  number: (field, ctx) =>
    ctx.compact ? stepperInput(field, ctx) : numberInput(ctx, field, field.unit),
  boolean: (field, ctx) => toggleInput(field, ctx),
  select: (field, ctx) => selectInput(field, ctx),
  secret: (_field, ctx) => secretInput(ctx),
  host: (_field, ctx) => textInput(ctx, { inputMode: "url", clean: hostOfUrl }),
  duration: (field, ctx) =>
    numberInput(ctx, { min: field.min ?? 0, max: field.max, step: 1 }, ctx.t("core.form.seconds")),
  list: (field, ctx) => listInput(field, ctx),
  deviceRef: (field, ctx) => deviceInput(field, ctx),
  nodeRef: (field, ctx) => nodeInput(field, ctx),
};

export function renderControl(field: SettingField, ctx: ControlContext): TemplateResult {
  return CONTROLS[field.type](field as never, ctx);
}

export function isMasked(value: FormValue | undefined): value is { set: boolean } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inputValue(event: Event): string {
  return (event.target as HTMLInputElement).value;
}

/** Eingefügte URL → Host: `http://192.168.1.5/` → `192.168.1.5`; ohne `://` unverändert */
export function hostOfUrl(text: string): string {
  const match = /^\s*[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(text);
  return match ? match[1] : text;
}

interface TextOptions {
  maxLength?: number;
  inputMode?: string;
  /** Bereinigt die Eingabe; `live`, damit das Feld den bereinigten Wert auch zeigt */
  clean?: (text: string) => string;
}

function textInput(ctx: ControlContext, options: TextOptions) {
  const clean = options.clean ?? ((text: string) => text);
  return html`<input
    id=${ctx.id}
    type="text"
    autocomplete="off"
    spellcheck="false"
    inputmode=${ifDefined(options.inputMode)}
    maxlength=${ifDefined(options.maxLength)}
    aria-invalid=${ctx.invalid}
    ?disabled=${ctx.disabled === true}
    .value=${live(typeof ctx.value === "string" ? ctx.value : "")}
    @input=${(event: Event) => ctx.set(clean(inputValue(event)) || null)}
  />`;
}

/** Textfeld mit Icon-Button „Neu generieren“ rechts im Feld */
function generatedInput(option: GenerateOption, ctx: ControlContext, maxLength?: number) {
  const label = ctx.t("core.form.generate");
  return html`<span class="generated">
    ${textInput(ctx, { maxLength })}
    <button
      type="button"
      class="regenerate"
      ?disabled=${ctx.disabled === true}
      aria-label=${label}
      title=${label}
      @click=${() => ctx.set(generatedValue(option, ctx.t))}
    >
      <voltgate-icon name="refresh" size="16"></voltgate-icon>
    </button>
  </span>`;
}

function numberInput(
  ctx: ControlContext,
  limits: { min?: number; max?: number; step?: number },
  unit?: string,
) {
  return html`<span class="with-unit">
    <input
      id=${ctx.id}
      type="number"
      inputmode="decimal"
      min=${ifDefined(limits.min)}
      max=${ifDefined(limits.max)}
      step=${limits.step ?? "any"}
      aria-invalid=${ctx.invalid}
      ?disabled=${ctx.disabled === true}
      .value=${typeof ctx.value === "number" ? String(ctx.value) : ""}
      @input=${(event: Event) => ctx.set(numberOf(event))}
    />${unit ? html`<span class="unit">${unit}</span>` : nothing}
  </span>`;
}

/** Zahlenfeld mit −/+ links und rechts (kompaktes Formular) */
function stepperInput(field: FieldOf<"number">, ctx: ControlContext) {
  const value = typeof ctx.value === "number" ? ctx.value : null;
  const label = ctx.t(field.label);
  const button = (direction: 1 | -1, icon: string, text: string) =>
    html`<button
      type="button"
      class="step"
      aria-label=${ctx.t(text, { label })}
      ?disabled=${ctx.disabled === true}
      @click=${() => ctx.set(steppedValue(value, direction, field))}
    >
      <voltgate-icon name=${icon} size="14" stroke="2"></voltgate-icon>
    </button>`;
  return html`<span class="with-unit">
    <span class="stepper">
      ${button(-1, "minus", "core.form.decrease")}${numberInput(ctx, field)}${button(1, "plus", "core.form.increase")}
    </span>
    ${field.unit ? html`<span class="unit">${field.unit}</span>` : nothing}
  </span>`;
}

/**
 * Nächster Wert für −/+: um `step` (sonst 1) weiter, auf das Raster gerundet und in den Grenzen;
 * ein leeres Feld beginnt bei `default`, sonst `min`, sonst 0
 */
export function steppedValue(
  value: number | null,
  direction: 1 | -1,
  field: { min?: number; max?: number; step?: number; default?: number },
): number {
  const clamp = (n: number) => Math.min(field.max ?? n, Math.max(field.min ?? n, n));
  if (value === null) return clamp(field.default ?? field.min ?? 0);
  const step = field.step ?? 1;
  const next = Math.round((value + direction * step) / step) * step;
  return clamp(Number(next.toFixed(6)));
}

/** Chip statt Schalter (`display: "chip"`); das Formular stellt aufeinanderfolgende in eine Zeile */
export function chipInput(field: FieldOf<"boolean">, ctx: ControlContext) {
  const on = ctx.value === true;
  return html`<button
    type="button"
    class="chip"
    id=${ctx.id}
    data-key=${field.key}
    aria-pressed=${on ? "true" : "false"}
    ?disabled=${ctx.disabled === true}
    @click=${() => ctx.set(!on)}
  >
    ${ctx.t(field.label)}
  </button>`;
}

/** Leeres oder ungültiges Zahlenfeld ergibt `null` */
function numberOf(event: Event): number | null {
  const number = (event.target as HTMLInputElement).valueAsNumber;
  return Number.isNaN(number) ? null : number;
}

/** Schalter mit Text rechts; ein Klick auf den Text schaltet mit */
function toggleInput(field: FieldOf<"boolean">, ctx: ControlContext) {
  const label = ctx.t(field.label);
  // Das Formular meldet selbst `voltgate-change` mit `{key, value}`; das Ereignis des Schalters bleibt innen
  const onChange = (event: CustomEvent<{ checked: boolean }>) => {
    event.stopPropagation();
    ctx.set(event.detail.checked);
  };
  const onText = (event: Event) =>
    ((event.currentTarget as HTMLElement).previousElementSibling as HTMLElement | null)?.click();
  return html`<div class="toggle-row">
    <voltgate-toggle
      id=${ctx.id}
      label=${label}
      ?disabled=${ctx.disabled === true}
      .checked=${ctx.value === true}
      @voltgate-change=${onChange}
    ></voltgate-toggle>
    <span class="toggle-text" @click=${onText}>${label}</span>
  </div>`;
}

function selectInput(field: FieldOf<"select">, ctx: ControlContext) {
  const options = field.options.map((option) => ({ ...option, label: ctx.t(option.label) }));
  return choice(ctx, options, !field.required || ctx.value === null || ctx.value === undefined);
}

/** Auswahlliste; mit `empty` gibt es „keine Auswahl“ (Wert `null`) */
function choice(ctx: ControlContext, options: DeviceOption[], empty: boolean) {
  const onChange = (event: Event) => ctx.set(inputValue(event) || null);
  return html`<select
    id=${ctx.id}
    aria-invalid=${ctx.invalid}
    ?disabled=${ctx.disabled === true}
    @change=${onChange}
  >
    ${empty ? html`<option value="">${ctx.t("core.form.none")}</option>` : nothing}
    ${options.map(
      (option) =>
        html`<option value=${option.value} ?selected=${option.value === ctx.value}>
          ${option.label}
        </option>`,
    )}
  </select>`;
}

/** Leeres Feld heißt „unverändert“; „Entfernen“ löscht einen gespeicherten Wert */
function secretInput(ctx: ControlContext) {
  const stored = isMasked(ctx.initial) && ctx.initial.set;
  const onInput = (event: Event) => ctx.set(inputValue(event) || (ctx.initial ?? null));
  return html`<span class="secret">
      <input
        id=${ctx.id}
        type="password"
        autocomplete="new-password"
        aria-invalid=${ctx.invalid}
        ?disabled=${ctx.disabled === true}
        .value=${typeof ctx.value === "string" ? ctx.value : ""}
        @input=${onInput}
      />${stored && !ctx.disabled ? secretClear(ctx) : nothing}
    </span>
    ${secretHint(ctx, stored)}`;
}

function secretClear(ctx: ControlContext) {
  return html`<button type="button" class="link" @click=${() => ctx.set(null)}>
    ${ctx.t("core.form.secretClear")}
  </button>`;
}

function secretHint(ctx: ControlContext, stored: boolean) {
  if (stored && ctx.value === null)
    return html`<small class="hint">${ctx.t("core.form.secretCleared")}</small>`;
  if (isMasked(ctx.value) && ctx.value.set)
    return html`<small class="hint">${ctx.t("core.form.secretSet")}</small>`;
  return nothing;
}

/** Eine Zeile pro Eintrag; leere Zeilen fallen weg */
function listInput(field: FieldOf<"list">, ctx: ControlContext) {
  const items = Array.isArray(ctx.value) ? ctx.value : [];
  const onInput = (event: Event) => {
    const lines = (event.target as HTMLTextAreaElement).value.split("\n");
    const texts = lines.map((line) => line.trim()).filter((line) => line !== "");
    ctx.set(field.item === "number" ? texts.map(Number) : texts);
  };
  return html`<textarea
      id=${ctx.id}
      rows="3"
      aria-invalid=${ctx.invalid}
      ?disabled=${ctx.disabled === true}
      .value=${items.join("\n")}
      @change=${onInput}
    ></textarea>
    <small class="hint">${ctx.t("core.form.listHint")}</small>`;
}

/** Nur Geräte mit der geforderten Capability */
function deviceInput(field: FieldOf<"deviceRef">, ctx: ControlContext) {
  const devices = ctx.devices.filter((device) => device.provides?.includes(field.capability));
  if (devices.length === 0)
    return html`<small class="hint">${ctx.t("core.form.noDevices")}</small>`;
  return choice(ctx, devices, true);
}

/** Knoten des geforderten Typs: Auswahlliste bzw. mit `multiple` Pills mit Menü */
function nodeInput(field: FieldOf<"nodeRef">, ctx: ControlContext) {
  const nodes = ctx.nodes.filter((node) => node.type === field.nodeType);
  if (nodes.length === 0) return html`<small class="hint">${ctx.t("core.form.noNodes")}</small>`;
  if (!field.multiple) return choice(ctx, nodes, true);
  // Das Formular meldet selbst `voltgate-change` mit `{key, value}`
  const onChange = (event: CustomEvent<{ value: string[] }>) => ctx.set(event.detail.value);
  return html`<voltgate-multi-select
    id=${ctx.id}
    label=${ctx.t(field.label)}
    ?required=${field.required === true}
    ?disabled=${ctx.disabled === true}
    .options=${nodes}
    .value=${Array.isArray(ctx.value) ? ctx.value.map(String) : []}
    .t=${ctx.t}
    @voltgate-change=${onChange}
  ></voltgate-multi-select>`;
}

/** Felder, deren Element den Namen selbst zeigt; `nodes` leer: nur der Hinweis, mit Namen darüber */
export function showsOwnLabel(field: SettingField, nodes: readonly NodeOption[]): boolean {
  if (field.type !== "nodeRef") return field.type === "boolean";
  return field.multiple === true && nodes.some((node) => node.type === field.nodeType);
}
