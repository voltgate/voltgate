// Generischer Befehl einer Capability: ein Eingabefeld pro Argument, Ergebnis mit Bestätigungszeit
import type { CommandDef, CommandResult, DatapointDef } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

export class DeviceCommand extends LitElement {
  static override properties = {
    device: { type: String },
    capability: { type: String },
    command: { attribute: false },
    current: { attribute: false },
    args: { state: true },
    busy: { state: true },
    message: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      form {
        display: flex;
        flex-wrap: wrap;
        align-items: end;
        gap: var(--voltgate-space-2);
      }
      p {
        margin: var(--voltgate-space-1) 0 0;
      }
    `,
  ];
  declare device: string;
  declare capability: string;
  declare command: CommandDef;
  /** Aktuelle Werte der Capability; daraus kommen die Vorschläge für die Argumente */
  declare current: Record<string, unknown>;
  declare args: Record<string, unknown>;
  declare busy: boolean;
  declare message: string;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.current = {};
    this.args = {};
    this.busy = false;
    this.message = "";
    this.error = "";
  }

  override render() {
    return html`<form @submit=${this.submit} data-command=${this.command.name}>
        ${this.command.args.map((arg) => this.renderArg(arg))}
        <voltgate-button type="submit" ?disabled=${this.busy}
          >${t(this.command.label)}</voltgate-button
        >
      </form>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.message ? html`<p class="success" role="status">${this.message}</p>` : nothing}`;
  }

  private renderArg(arg: DatapointDef) {
    const value = this.argValue(arg);
    const set = (next: unknown) => (this.args = { ...this.args, [arg.key]: next });
    if (arg.type === "boolean") {
      return html`<label class="inline"
        ><input
          type="checkbox"
          name=${arg.key}
          .checked=${value === true}
          @change=${(event: Event) => set((event.target as HTMLInputElement).checked)}
        />${t(arg.label)}</label
      >`;
    }
    return html`<label>${t(arg.label)} ${this.renderInput(arg, value, set)}</label>`;
  }

  private renderInput(arg: DatapointDef, value: unknown, set: (next: unknown) => void) {
    const numeric = arg.type === "number" || arg.type === "integer";
    const read = (event: Event) => {
      const raw = (event.target as HTMLInputElement | HTMLSelectElement).value;
      set(numeric ? Number(raw) : raw);
    };
    if (arg.values) return selectInput(arg, value, read);
    return html`<input
      name=${arg.key}
      type=${numeric ? "number" : "text"}
      min=${arg.min ?? ""}
      max=${arg.max ?? ""}
      step=${arg.type === "integer" ? 1 : "any"}
      .value=${typeof value === "number" || typeof value === "string" ? String(value) : ""}
      @input=${read}
    />`;
  }

  /** Eingabe des Nutzers, sonst der aktuelle Zustand (Schalter: das Gegenteil) */
  private argValue(arg: DatapointDef): unknown {
    if (Object.hasOwn(this.args, arg.key)) return this.args[arg.key];
    const datapoint = Object.entries(this.command.confirms ?? {}).find(([, a]) => a === arg.key);
    const now = datapoint ? this.current[datapoint[0]] : undefined;
    if (arg.type === "boolean") return now !== true;
    return now ?? arg.values?.[0];
  }

  /** Fehlergrenze des Befehls: Ergebnis oder Fehler unter dem Formular */
  private async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy) return;
    this.busy = true;
    try {
      this.error = "";
      this.message = "";
      const args = Object.fromEntries(this.command.args.map((a) => [a.key, this.argValue(a)]));
      const body = { capability: this.capability, name: this.command.name, args };
      const path = `/api/v1/devices/${this.device}/commands`;
      const result = await api<CommandResult>(path, { method: "POST", body });
      this.args = {};
      this.message = t("shell.devices.confirmed", { ms: Math.round(result.ms) });
    } catch (err) {
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }
}

function selectInput(arg: DatapointDef, value: unknown, read: (event: Event) => void) {
  return html`<select name=${arg.key} @change=${read}>
    ${(arg.values ?? []).map(
      (option) =>
        html`<option value=${option} ?selected=${option === value}>
          ${optionLabel(arg, option)}
        </option>`,
    )}
  </select>`;
}

function optionLabel(arg: DatapointDef, option: string | number): string {
  const key = `core.value.${arg.key}.${option}`;
  const text = t(key);
  return text === key ? String(option) : text;
}

customElements.define("voltgate-device-command", DeviceCommand);
