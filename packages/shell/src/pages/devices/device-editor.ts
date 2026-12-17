// Gerät anlegen oder bearbeiten: Gerätetyp, Name, Konfiguration (voltgate-form), „Verbindung testen“.
// Beim Anlegen stehen in der Auswahl auch Gerätetypen aus dem Marketplace; deren Addon wird nach
// dem Installationsplan installiert, danach erscheint das Formular des Typs.
import type {
  DeviceConfig,
  DeviceInfo,
  DeviceTestResult,
  DeviceTypeInfo,
  DiscoveryEntry,
  MarketplaceCatalogError,
  MarketplaceDeviceType,
  SettingsSchema,
} from "@voltgate/sdk/schema";
import type { DeviceOption, FormErrors, FormValue, VoltgateForm } from "@voltgate/ui";
import { css, html, LitElement, nothing, type PropertyValues, type TemplateResult } from "lit";
import { api, ApiError } from "../../api.js";
import type { ConfirmDialog } from "../../confirm-dialog.js";
import { errorText } from "../../errors.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import "../../confirm-dialog.js";
import "./device-offer.js";
import { offerAddonName, offerText } from "../addons/marketplace-entry.js";
import { installFromCatalog } from "../addons/marketplace-install.js";

const translate = (key: string, params?: Record<string, string | number>) => t(key, params);

/** Name mit Zusatz „empfohlen“ */
function withRecommended(name: string, recommended: boolean | undefined): string {
  return recommended ? `${name} (${t("shell.devices.recommended")})` : name;
}

/** Marketplace-Typ als „<Typ> · <Addon>“ */
function offerLabel(offer: MarketplaceDeviceType): string {
  const name = `${offerText(offer, "name")} · ${offerAddonName(offer)}`;
  return withRecommended(name, offer.recommended);
}

function optionGroup(label: string, options: TemplateResult[]) {
  return options.length ? html`<optgroup label=${t(label)}>${options}</optgroup>` : nothing;
}

/** Typ, der nach dem Neuladen der Typen ausgewählt wird (nach Installation bzw. für ein `preset`) */
interface PendingType {
  addon: string;
  type: string;
  preset?: DiscoveryEntry;
}

export class DeviceEditor extends LitElement {
  static override properties = {
    types: { attribute: false },
    offers: { attribute: false },
    offerErrors: { attribute: false },
    device: { attribute: false },
    preset: { attribute: false },
    deviceOptions: { attribute: false },
    type: { state: true },
    offer: { state: true },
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
  /** Gerätetypen nicht installierter Addons aus den Katalogen */
  declare offers: MarketplaceDeviceType[];
  /** Nicht erreichbare Kataloge */
  declare offerErrors: MarketplaceCatalogError[];
  /** Gesetzt beim Bearbeiten, sonst wird ein Gerät angelegt */
  declare device: DeviceInfo | undefined;
  /** Gefundenes Gerät aus der Inbox: Typ, Name und Config vorausgefüllt */
  declare preset: DiscoveryEntry | undefined;
  declare deviceOptions: DeviceOption[];
  declare type: DeviceTypeInfo | undefined;
  declare offer: MarketplaceDeviceType | undefined;
  declare name: string;
  declare config: { schema: SettingsSchema; values: Record<string, FormValue> } | undefined;
  declare errors: FormErrors;
  declare result: DeviceTestResult | undefined;
  declare busy: boolean;
  declare error: string;
  private pending: PendingType | undefined;

  constructor() {
    super();
    new StoreController(this);
    this.types = [];
    this.offers = [];
    this.offerErrors = [];
    this.device = undefined;
    this.preset = undefined;
    this.deviceOptions = [];
    this.type = undefined;
    this.offer = undefined;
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

  /** Typ des gefundenen Geräts; fehlt er noch (Addon erst installiert), folgt er mit den Typen */
  private applyPreset(): void {
    const preset = this.preset;
    if (!preset) return;
    this.pending = { addon: preset.addon, type: preset.type, preset };
    this.takePending();
  }

  /** Neue Typen (nach einer Installation): den vorgemerkten Typ auswählen */
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("types") && this.pending) this.takePending();
  }

  private takePending(): void {
    const pending = this.pending;
    if (!pending) return;
    const { addon, type: name } = pending;
    const type = this.types.find((each) => each.addon === addon && each.type === name);
    if (!type) return;
    this.pending = undefined;
    this.offer = undefined;
    this.type = type;
    this.name = pending.preset?.name ?? t(type.name);
    const values = (pending.preset?.config ?? {}) as Record<string, FormValue>;
    this.config = { schema: type.config, values };
  }

  /** Die Auswahl folgt dem Zustand, auch wenn sich die Optionen geändert haben */
  override updated(): void {
    const select = this.renderRoot.querySelector<HTMLSelectElement>("select[name=type]");
    if (select) select.value = this.selectedValue();
  }

  override render() {
    const heading = this.device
      ? t("shell.devices.editTitle", { name: this.device.name })
      : t("shell.devices.add");
    return html`<voltgate-card heading=${heading}>
      <div class="stack">
        ${this.device ? nothing : this.renderTypeSelect()}
        ${this.offer ? this.renderOffer(this.offer) : this.renderEditor()} ${this.renderResult()}
      </div>
      <voltgate-confirm-dialog></voltgate-confirm-dialog>
    </voltgate-card>`;
  }

  private renderEditor() {
    return html`${this.renderName()} ${this.config ? this.renderForm(this.config) : nothing}
    ${this.renderActions()}`;
  }

  private renderTypeSelect() {
    return html`<label
        >${t("shell.devices.type")}
        <select name="type" @change=${this.chooseType}>
          <option value="">${t("shell.devices.chooseType")}</option>
          ${this.renderGroups()}
        </select>
      </label>
      ${
        this.type?.description
          ? html`<p class="hint" data-testid="type-description">${t(this.type.description)}</p>`
          : nothing
      }
      ${this.renderOfferErrors()}`;
  }

  /** Nicht erreichbare Kataloge: übersetzter Hinweis, darunter der Fehlertext */
  private renderOfferErrors() {
    return this.offerErrors.map(
      (error) =>
        html`<p class="hint" role="note" data-testid="offer-error">
          ${t("shell.devices.offer.unreachable", { catalog: error.catalog })}<br /><small
            >${error.error}</small
          >
        </p>`,
    );
  }

  /** Gruppen „Installiert“ und „Im Marketplace“, jeweils nur mit Einträgen */
  private renderGroups() {
    const installed = this.types.map(
      (type, index) =>
        html`<option value="i:${index}">
          ${withRecommended(t(type.name), type.recommended)}
        </option>`,
    );
    const offers = this.offers.map(
      (offer, index) => html`<option value="m:${index}">${offerLabel(offer)}</option>`,
    );
    return html`${optionGroup("shell.devices.groupInstalled", installed)}
    ${optionGroup("shell.devices.groupMarketplace", offers)}`;
  }

  private selectedValue(): string {
    if (this.offer) return `m:${this.offers.indexOf(this.offer)}`;
    return this.type ? `i:${this.types.indexOf(this.type)}` : "";
  }

  private renderOffer(offer: MarketplaceDeviceType) {
    return html`<voltgate-device-offer
        .offer=${offer}
        ?busy=${this.busy}
        @install=${() => void this.install(offer)}
      ></voltgate-device-offer>
      <div class="actions">
        <voltgate-button @click=${this.close}>${t("shell.cancel")}</voltgate-button>
      </div>`;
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

  /** Wert `i:<n>` (installiert) bzw. `m:<n>` (Marketplace) */
  private chooseType(event: Event): void {
    const [group, index] = (event.target as HTMLSelectElement).value.split(":");
    const previous = this.type;
    this.type = group === "i" ? this.types[Number(index)] : undefined;
    this.offer = group === "m" ? this.offers[Number(index)] : undefined;
    this.pending = undefined;
    this.config = this.type ? { schema: this.type.config, values: {} } : undefined;
    // Den Namen nur vorschlagen, solange der Nutzer keinen eigenen eingegeben hat
    if (this.name === "" || (previous && this.name === t(previous.name)))
      this.name = this.type ? t(this.type.name) : "";
    this.errors = {};
    this.result = undefined;
  }

  /** Addon nach Plan installieren; danach meldet `installed`, die Seite lädt die Typen neu */
  private async install(offer: MarketplaceDeviceType): Promise<void> {
    await this.run(async () => {
      const dialog = this.renderRoot.querySelector<ConfirmDialog>("voltgate-confirm-dialog");
      if (!dialog) throw new Error("confirm dialog not rendered");
      const request = { id: offer.addon, channel: offer.channel, name: offerAddonName(offer) };
      if (!(await installFromCatalog(dialog, request))) return;
      this.pending = { addon: offer.addon, type: offer.type };
      this.dispatchEvent(new CustomEvent("installed", { bubbles: true, composed: true }));
    });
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
