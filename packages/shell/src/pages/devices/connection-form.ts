// Schritt 2 von „Gerät hinzufügen“ und „Verbindung bearbeiten“: Name der Verbindung, Formular des
// Gerätetyps (`voltgate-form`) und „Verbindung testen“. Beim Anlegen testet „Weiter“ die Werte und
// meldet erst nach einem erfolgreichen Test `voltgate-connected` mit dem Entwurf (`Draft`); beim
// Bearbeiten speichert „Speichern“ über `PUT /api/v1/devices/:id` und meldet `voltgate-saved`; nach
// einem erfolgreichen neuen Test mit den erkannten Capabilities und der Kennung (→ ADR-009; weicht
// sie von der gespeicherten ab, sagt es das vor dem Speichern). Fällt dabei das Schalten weg, fragt
// es vorher nach („Schalten fällt weg“); passt eine Funktion nicht mehr, speichert es nicht. Oben
// steht beim Bearbeiten der Schalter „Verbindung aktiv“; ist nur er geändert, geht nur `enabled` an
// den Core, damit sich auch eine Verbindung mit unvollständigen Angaben deaktivieren lässt.
import { capabilityLoss, type CapabilityLoss } from "@voltgate/sdk/internal";
import type {
  Asset,
  DeviceConfig,
  DeviceInfo,
  DeviceTestResult,
  DeviceTypeInfo,
  DeviceUpdateBody,
  SettingsSchema,
} from "@voltgate/sdk/schema";
import type { DeviceOption, FormErrors, FormValue, VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing } from "lit";
import { live } from "lit/directives/live.js";
import { api } from "../../api.js";
import { fieldErrorsOf, guarded, guardedOnce, type GuardOptions } from "../../errors.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import "../../confirm-dialog.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { abilityList, detectedOf, draftOf, nextAction } from "./add-model.js";

const translate = (key: string, params?: Record<string, string | number>) => t(key, params);

export class ConnectionForm extends LitElement {
  static override properties = {
    type: { attribute: false },
    device: { attribute: false },
    assets: { attribute: false },
    name: { attribute: false },
    values: { attribute: false },
    result: { attribute: false },
    host: { attribute: false },
    deviceOptions: { attribute: false },
    schema: { state: true },
    enabled: { state: true },
    errors: { state: true },
    busy: { state: true },
    testing: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: var(--voltgate-space-2);
      }
      .actions span {
        display: flex;
        gap: var(--voltgate-space-2);
      }
      .enabled {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--voltgate-space-4);
        padding: var(--voltgate-space-2-5) var(--voltgate-space-3);
        border-radius: var(--voltgate-radius-control);
        background: var(--voltgate-color-surface-sunken);
      }
      .enabled p {
        margin: var(--voltgate-space-0-5) 0 0;
        font-size: var(--voltgate-font-size-hint);
      }
    `,
  ];
  declare type: DeviceTypeInfo;
  /** Gesetzt beim Bearbeiten, sonst entsteht ein Entwurf für Schritt 3 */
  declare device: DeviceInfo | undefined;
  /** Geräte der Verbindung (beim Bearbeiten, für die Warnung vor weniger Capabilities) */
  declare assets: Asset[];
  declare name: string;
  declare values: Record<string, unknown>;
  /** Ergebnis des letzten Tests der aktuellen Werte */
  declare result: DeviceTestResult | undefined;
  /** Adresse eines Fundes, für den Kopf in Schritt 3 */
  declare host: string | undefined;
  declare deviceOptions: DeviceOption[];
  declare schema: SettingsSchema | undefined;
  /** Entwurf von „Verbindung aktiv“ (beim Bearbeiten) */
  declare enabled: boolean;
  declare errors: FormErrors;
  declare busy: boolean;
  /** Verbindungstest läuft (auch der von „Weiter“) */
  declare testing: boolean;
  declare error: string;
  /** Name oder Werte des Formulars geändert */
  private edited = false;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, { device: undefined, assets: [], name: "", values: {}, result: undefined });
    Object.assign(this, { host: undefined, deviceOptions: [], schema: undefined, errors: {} });
    Object.assign(this, { enabled: true, busy: false, testing: false, error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const device = this.device;
    if (!device) {
      this.schema = this.type.config;
      return;
    }
    this.enabled = device.enabled;
    void guarded(this, async () => {
      const config = await api<DeviceConfig>(`/api/v1/devices/${device.id}/config`);
      Object.assign(this, { schema: config.schema, values: config.values });
    });
  }

  override render() {
    return html`<form class="stack" data-testid="connection-form" @submit=${this.submit}>
      ${this.device ? this.renderEnabled() : nothing} ${this.renderType()} ${this.renderName()}
      ${this.schema ? this.renderForm(this.schema) : nothing} ${this.renderResult()}
      ${this.renderActions()}
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </form>`;
  }

  private renderEnabled() {
    const label = t("shell.devices.connection.enable");
    return html`<div class="enabled">
      <div>
        <strong>${label}</strong>
        <p class="hint">${t("shell.devices.connection.enableHint")}</p>
      </div>
      <voltgate-toggle
        data-testid="enabled"
        label=${label}
        .checked=${live(this.enabled)}
        @voltgate-change=${(e: CustomEvent<{ checked: boolean }>) => (this.enabled = e.detail.checked)}
      ></voltgate-toggle>
    </div>`;
  }

  private renderType() {
    const description = this.type.description;
    return html`<div>
      <strong>${t(this.type.name)}</strong>
      ${description ? html`<p class="hint" data-testid="type-description">${t(description)}</p>` : nothing}
    </div>`;
  }

  private renderName() {
    return html`<label
      >${t("shell.devices.name")}
      <input name="name" maxlength="80" required .value=${this.name} @input=${this.rename} />
    </label>`;
  }

  private readonly rename = (event: Event) => {
    this.name = (event.target as HTMLInputElement).value;
    this.edited = true;
  };

  private renderForm(schema: SettingsSchema) {
    return html`<voltgate-form
      .schema=${schema}
      .values=${this.values}
      .errors=${this.errors}
      .devices=${this.deviceOptions.filter((option) => option.value !== this.device?.id)}
      .t=${translate}
      @voltgate-change=${this.changeValues}
    ></voltgate-form>`;
  }

  /** Ein Testergebnis gilt nur für die getesteten Werte */
  private readonly changeValues = () => {
    this.result = undefined;
    this.edited = true;
  };

  private renderResult() {
    if (this.error) return html`<p class="error" role="alert">${this.error}</p>`;
    const result = this.result;
    if (!result) return nothing;
    const text = t(result.message.key, result.message.params);
    return html`<p class=${result.ok ? "success" : "error"} role="status" data-testid="test-result">
        ${text}
      </p>
      ${result.ok && result.identity ? this.renderIdentity(result.identity) : nothing}`;
  }

  /** Gemeldete Kennung; beim Bearbeiten mit Hinweis, wenn sie die gespeicherte ersetzt */
  private renderIdentity(identity: string) {
    const stored = this.device?.identity?.value;
    const changed = stored !== undefined && stored !== identity;
    return html`<p class="hint" data-testid="test-identity">
      ${t("shell.devices.testResult.identity", { identity })}
      ${changed ? html`<br />${t("shell.devices.testResult.identityChanged", { stored })}` : nothing}
    </p>`;
  }

  private renderActions() {
    const ready = this.name.trim() !== "" && this.schema !== undefined && !this.busy;
    const editing = this.device !== undefined;
    return html`<div class="actions">
      <voltgate-button @click=${this.leave}
        >${t(editing ? "shell.cancel" : "shell.devices.add.back")}</voltgate-button
      >
      <span>
        ${this.renderTest(ready)}
        <voltgate-button variant="primary" type="submit" ?disabled=${!ready}
          >${t(editing ? "shell.save" : "shell.devices.add.next")}</voltgate-button
        >
      </span>
    </div>`;
  }

  /** „Verbindung testen“; während des Tests drehen sich die Pfeile statt des Verbindungs-Icons */
  private renderTest(ready: boolean) {
    return html`<voltgate-button
      icon="link"
      busy-icon="refresh"
      ?disabled=${!ready}
      ?busy=${this.testing}
      @click=${() => void this.test()}
      >${t("shell.devices.test")}</voltgate-button
    >`;
  }

  /** Formularwerte, oder `undefined`, wenn das Formular Fehler zeigt */
  private formValues(): Record<string, FormValue> | undefined {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form) return {};
    return form.validate() ? form.value : undefined;
  }

  /** Getestete Werte; `undefined` bei Fehlern im Formular oder solange schon eine Aktion läuft */
  private async test(): Promise<Record<string, FormValue> | undefined> {
    const config = this.formValues();
    if (!config || this.busy) return undefined;
    const { addon, type } = this.type;
    const body = { addon, type, config, device: this.device?.id };
    const test = async () => {
      this.result = await api<DeviceTestResult>("/api/v1/devices/test", { method: "POST", body });
    };
    this.testing = true;
    await guardedOnce(this, test, this.markFields);
    this.testing = false;
    return config;
  }

  private readonly submit = (event: Event) => {
    event.preventDefault();
    void (this.device ? this.save(this.device) : this.next());
  };

  /** Weiter erst nach einem erfolgreichen Test der aktuellen Werte */
  private async next(): Promise<void> {
    const config = nextAction(this.result) === "test" ? await this.test() : this.formValues();
    const result = this.result;
    if (!config || !result?.ok) return;
    const body = { addon: this.type.addon, type: this.type.type, name: this.name.trim(), config };
    this.emit("voltgate-connected", draftOf(body, this.type, result, this.host));
  }

  /** Nur „Verbindung aktiv“ geändert: ohne Prüfung des Formulars und ohne seine Werte speichern */
  private onlyEnabledChanged(device: DeviceInfo): boolean {
    return this.enabled !== device.enabled && !this.edited && !this.result;
  }

  private async put(device: DeviceInfo, body: DeviceUpdateBody): Promise<void> {
    const saved = await api<DeviceInfo>(`/api/v1/devices/${device.id}`, { method: "PUT", body });
    this.emit("voltgate-saved", saved);
  }

  /** Mit erkannten Capabilities nur nach erfolgreichem Test und, falls nötig, nach Rückfrage */
  private async save(device: DeviceInfo): Promise<void> {
    const { enabled } = this;
    if (this.onlyEnabledChanged(device))
      return guardedOnce(this, () => this.put(device, { enabled }));
    const config = this.formValues();
    if (!config) return;
    const save = async () => {
      const detected = detectedOf(this.result);
      if (detected.provides && !(await this.acceptLoss(device, detected.provides))) return;
      await this.put(device, { name: this.name.trim(), enabled, config, ...detected });
    };
    await guardedOnce(this, save, this.markFields);
  }

  /** Funktion passt nicht mehr: Fehlerzeile; Schalten fällt weg: Rückfrage */
  private async acceptLoss(device: DeviceInfo, provides: string[]): Promise<boolean> {
    const loss = capabilityLoss(this.assets, device.provides, provides);
    if (loss.invalid.length > 0) {
      this.error = t("shell.devices.loss.invalid", { assets: this.assetNames(loss.invalid) });
      return false;
    }
    if (loss.revoke.length === 0) return true;
    const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
    if (!dialog) throw new Error("confirm dialog not rendered");
    return dialog.ask({
      heading: t("shell.devices.loss.title"),
      body: this.lossText(device.provides, provides, loss),
      confirm: t("shell.devices.loss.confirm"),
    });
  }

  private lossText(before: readonly string[], after: string[], loss: CapabilityLoss): string {
    const words = (list: readonly string[]) => abilityList(list, t, store.i18n.locale);
    return t("shell.devices.loss.text", {
      detected: words(after),
      lost: words(before.filter((capability) => !after.includes(capability))),
      assets: this.assetNames(loss.revoke),
    });
  }

  private assetNames(ids: readonly string[]): string {
    const names = ids.map((id) => this.assets.find((asset) => asset.id === id)?.name ?? id);
    return new Intl.ListFormat(store.i18n.locale, { type: "conjunction" }).format(names);
  }

  private readonly leave = () => this.emit("voltgate-back", undefined);

  private emit(name: string, detail: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  /** `settings-invalid` markiert die Felder im Formular */
  private readonly markFields: GuardOptions = {
    onError: (err) => (this.errors = fieldErrorsOf(err) ?? this.errors),
  };
}

customElements.define("voltgate-connection-form", ConnectionForm);
