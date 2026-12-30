// Zeile eines Befehls im Dialog „Befehle senden“: links Name und aktueller Wert, rechts die Eingabe.
// Mit einem einzigen Ja/Nein-Argument senden „Ausschalten“ und „Einschalten“ direkt, sonst gibt es ein
// Eingabefeld je Argument und einen Knopf. Darunter das Ergebnis mit Bestätigungszeit.
import type { CommandDef, CommandResult, DatapointDef } from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guardedOnce } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

const NS = "shell.devices.technik";

export class DeviceCommand extends LitElement {
  static override properties = {
    device: { type: String },
    capability: { type: String },
    heading: { type: String },
    now: { type: String },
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
      form,
      .input {
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-2);
      }
      form {
        align-items: center;
        justify-content: space-between;
      }
      .input {
        align-items: end;
      }
      .name {
        display: grid;
        gap: var(--voltgate-space-0-5);
      }
      .name small {
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-hint);
      }
      p {
        margin: var(--voltgate-space-1) 0 0;
      }
    `,
  ];
  declare device: string;
  declare capability: string;
  /** Name in der Zeile und aktueller Wert als Text, "" ohne Messung */
  declare heading: string;
  declare now: string;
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
    this.heading = "";
    this.now = "";
    this.current = {};
    this.args = {};
    this.busy = false;
    this.message = "";
    this.error = "";
  }

  override render() {
    return html`<form @submit=${this.submit} data-command=${this.command.name}>
        <div class="name">
          <strong>${this.heading}</strong>
          ${this.now ? html`<small data-testid="now">${t(`${NS}.now`, { value: this.now })}</small>` : nothing}
        </div>
        <div class="input">${this.renderInputs()}</div>
      </form>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.message ? html`<p class="success" role="status">${this.message}</p>` : nothing}`;
  }

  private renderInputs() {
    const { args, label } = this.command;
    if (args.length === 1 && args[0].type === "boolean") return this.renderSwitch(args[0].key);
    return html`${args.map((arg) => this.renderArg(arg))}
      <voltgate-button type="submit" ?disabled=${this.busy}>${t(label)}</voltgate-button>`;
  }

  private renderSwitch(key: string) {
    const button = (on: boolean, label: string) =>
      html`<voltgate-button ?disabled=${this.busy} @click=${() => void this.send({ [key]: on })}
        >${t(label)}</voltgate-button
      >`;
    return html`${button(false, `${NS}.turnOff`)} ${button(true, `${NS}.turnOn`)}`;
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

  /** Eingabe des Nutzers, sonst der aktuelle Zustand (Ja/Nein: das Gegenteil) */
  private argValue(arg: DatapointDef): unknown {
    if (Object.hasOwn(this.args, arg.key)) return this.args[arg.key];
    const datapoint = Object.entries(this.command.confirms ?? {}).find(([, a]) => a === arg.key);
    const now = datapoint ? this.current[datapoint[0]] : undefined;
    if (arg.type === "boolean") return now !== true;
    return now ?? arg.values?.[0];
  }

  private submit(event: Event): void {
    event.preventDefault();
    void this.send(Object.fromEntries(this.command.args.map((a) => [a.key, this.argValue(a)])));
  }

  /** Ergebnis oder Fehler stehen unter der Zeile */
  private async send(args: Record<string, unknown>): Promise<void> {
    await guardedOnce(this, async () => {
      this.message = "";
      const body = { capability: this.capability, name: this.command.name, args };
      const path = `/api/v1/devices/${this.device}/commands`;
      const result = await api<CommandResult>(path, { method: "POST", body });
      this.args = {};
      this.message = t("shell.devices.confirmed", { ms: Math.round(result.ms) });
    });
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
