// Gerät anlegen oder bearbeiten: Gerätetyp, Name, Konfiguration (voltgate-form), „Verbindung testen“
import type {
  DeviceConfig,
  DeviceInfo,
  DeviceTestResult,
  DeviceTypeInfo,
  DiscoveryEntry,
  SettingsSchema,
} from "@voltgate/sdk/schema";
import type { DeviceOption, FormErrors, FormValue, VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { api, ApiError } from "../../api.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";

const translate = (key: string, params?: Record<string, string | number>) => t(key, params);

/** Name des Gerätetyps, „empfohlene“ Typen mit Zusatz */
function typeLabel(type: DeviceTypeInfo): string {
  const name = t(type.name);
  return type.recommended ? `${name} (${t("shell.devices.recommended")})` : name;
}

export class DeviceEditor extends LitElement {
  static override properties = {
    types: { attribute: false },
    device: { attribute: false },
    preset: { attribute: false },
    deviceOptions: { attribute: false },
    type: { state: true },
    name: { state: true },
    config: { state: true },
    errors: { state: true },
    result: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--voltgate-space-2);
      }
    `,
  ];
  declare types: DeviceTypeInfo[];
  /** Gesetzt beim Bearbeiten, sonst wird ein Gerät angelegt */
  declare device: DeviceInfo | undefined;
  /** Gefundenes Gerät aus der Inbox: Typ, Name und Config vorausgefüllt */
  declare preset: DiscoveryEntry | undefined;
  declare deviceOptions: DeviceOption[];
  declare type: DeviceTypeInfo | undefined;
  declare name: string;
  declare config: { schema: SettingsSchema; values: Record<string, FormValue> } | undefined;
  declare errors: FormErrors;
  declare result: DeviceTestResult | undefined;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    this.types = [];
    this.device = undefined;
    this.preset = undefined;
    this.deviceOptions = [];
    this.type = undefined;
    this.name = "";
    this.config = undefined;
    this.errors = {};
    this.result = undefined;
    this.busy = false;
    this.error = "";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const device = this.device;
    if (!device) return this.applyPreset();
    this.name = device.name;
    this.type = this.types.find((each) => each.addon === device.addon && each.type === device.type);
    void this.run(async () => {
      this.config = await api<DeviceConfig>(`/api/v1/devices/${device.id}/config`);
    });
  }

  private applyPreset(): void {
    const preset = this.preset;
    if (!preset) return;
    this.type = this.types.find((each) => each.addon === preset.addon && each.type === preset.type);
    if (!this.type) return;
    this.name = preset.name;
    this.config = { schema: this.type.config, values: preset.config as Record<string, FormValue> };
  }

  override render() {
    const heading = this.device
      ? t("shell.devices.editTitle", { name: this.device.name })
      : t("shell.devices.add");
    return html`<voltgate-card heading=${heading}>
      <div class="stack">
        ${this.device ? nothing : this.renderTypeSelect()} ${this.renderName()}
        ${this.config ? this.renderForm(this.config) : nothing} ${this.renderActions()}
        ${this.renderResult()}
      </div>
    </voltgate-card>`;
  }

  private renderTypeSelect() {
    return html`<label
        >${t("shell.devices.type")}
        <select name="type" @change=${this.chooseType}>
          <option value="">${t("shell.devices.chooseType")}</option>
          ${this.types.map(
            (type, index) =>
              html`<option value=${index} ?selected=${type === this.type}>
                ${typeLabel(type)}
              </option>`,
          )}
        </select>
      </label>
      ${
        this.type?.description
          ? html`<p class="hint" data-testid="type-description">${t(this.type.description)}</p>`
          : nothing
      }`;
  }

  private renderName() {
    return html`<label
      >${t("shell.devices.name")}
      <input
        name="name"
        maxlength="80"
        .value=${this.name}
        @input=${(event: Event) => (this.name = (event.target as HTMLInputElement).value)}
      />
    </label>`;
  }

  private renderForm(config: NonNullable<DeviceEditor["config"]>) {
    return html`<voltgate-form
      .schema=${config.schema}
      .values=${config.values}
      .errors=${this.errors}
      .devices=${this.deviceOptions.filter((option) => option.value !== this.device?.id)}
      .t=${translate}
      @voltgate-change=${() => (this.result = undefined)}
    ></voltgate-form>`;
  }

  private renderActions() {
    const ready = this.type !== undefined && this.name.trim() !== "" && !this.busy;
    return html`<div class="actions">
      <voltgate-button variant="primary" ?disabled=${!ready} @click=${this.save}
        >${t("shell.save")}</voltgate-button
      >
      <voltgate-button ?disabled=${!ready} @click=${this.test}
        >${t("shell.devices.test")}</voltgate-button
      >
      <voltgate-button @click=${this.close}>${t("shell.cancel")}</voltgate-button>
    </div>`;
  }

  private renderResult() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    const result = this.result;
    if (!result) return nothing;
    const text = t(result.message.key, result.message.params);
    return html`<p class=${result.ok ? "success" : "error"} role="status" data-testid="test-result">
      ${text}
    </p>`;
  }

  private chooseType(event: Event): void {
    const index = (event.target as HTMLSelectElement).value;
    const previous = this.type;
    this.type = index === "" ? undefined : this.types[Number(index)];
    this.config = this.type ? { schema: this.type.config, values: {} } : undefined;
    // Den Namen nur vorschlagen, solange der Nutzer keinen eigenen eingegeben hat
    if (this.name === "" || (previous && this.name === t(previous.name)))
      this.name = this.type ? t(this.type.name) : "";
    this.errors = {};
    this.result = undefined;
  }

  /** Formularwerte, oder `undefined`, wenn das Formular Fehler zeigt */
  private formValues(): Record<string, FormValue> | undefined {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form) return {};
    return form.validate() ? form.value : undefined;
  }

  private async test(): Promise<void> {
    const config = this.formValues();
    const type = this.type;
    if (!config || !type) return;
    await this.run(async () => {
      const body = { addon: type.addon, type: type.type, config, device: this.device?.id };
      this.result = await api<DeviceTestResult>("/api/v1/devices/test", { method: "POST", body });
    });
  }

  private async save(): Promise<void> {
    const config = this.formValues();
    const type = this.type;
    if (!config || !type) return;
    await this.run(async () => {
      const name = this.name.trim();
      const device = this.device
        ? await api<DeviceInfo>(`/api/v1/devices/${this.device.id}`, {
            method: "PUT",
            body: { name, config },
          })
        : await api<DeviceInfo>("/api/v1/devices", {
            method: "POST",
            body: { addon: type.addon, type: type.type, name, config },
          });
      this.dispatchEvent(
        new CustomEvent("saved", { detail: device, bubbles: true, composed: true }),
      );
    });
  }

  private close(): void {
    this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
  }

  /** Fehlergrenze der Aktionen; `settings-invalid` markiert die Felder im Formular */
  private async run(action: () => Promise<void>): Promise<void> {
    this.busy = true;
    try {
      this.error = "";
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.code === "settings-invalid")
        this.errors = (err.details.fields ?? {}) as FormErrors;
      this.error = errorText(err);
    } finally {
      this.busy = false;
    }
  }
}

customElements.define("voltgate-device-editor", DeviceEditor);
