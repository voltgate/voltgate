// Dialog „Gerät hinzufügen“ (`#/devices/new`, nur Admin) in drei Schritten: Gerät wählen (Fund,
// Hersteller, Marketplace), Verbindung einrichten und testen, Einordnen. Erst „Gerät anlegen“ legt
// Verbindung und Geräte an, danach geht es zum ersten Gerät. Auf dem Telefon ein Vollbild-Sheet mit
// „‹ Zurück“ und „Schritt n von 3“ statt der Schrittanzeige. Schließen → `#/devices`. Mit `addon`
// (`#/devices/new/<addon>`) geht es bei einem einzigen Gerätetyp gleich zur Verbindung, sonst ist der
// Hersteller in Schritt 1 aufgeklappt.
import type {
  AddonInfo,
  AddonList,
  Asset,
  AssetList,
  DeviceInfo,
  DeviceList,
  DeviceTypeInfo,
  DeviceTypeList,
  HouseInfo,
  MarketplaceCatalogError,
  MarketplaceDeviceType,
  MarketplaceDeviceTypeList,
} from "@voltgate/sdk/schema";
import { css, html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { errorText, guarded } from "../../errors.js";
import { WideController } from "../../media.js";
import { navigate } from "../../router.js";
import { DEVICES_PATH, devicePath } from "../../routes.js";
import { StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import {
  back,
  choiceOf,
  connect,
  pick,
  type AddState,
  type Choice,
  type Draft,
} from "./add-model.js";
import "./asset-form.js";
import "./connection-form.js";
import "./pick-step.js";
import type { PickDetail } from "./pick-step.js";

const STEPS = ["pick", "connect", "place"] as const;

export class AddDialog extends LitElement {
  static override properties = {
    addon: { type: String },
    state: { state: true },
    types: { state: true },
    addons: { state: true },
    devices: { state: true },
    assets: { state: true },
    house: { state: true },
    offers: { state: true },
    offerErrors: { state: true },
    offersError: { state: true },
    error: { state: true },
  };
  static override styles = [
    pageStyles,
    css`
      .mobile-head {
        display: flex;
        align-items: center;
        gap: var(--voltgate-space-2);
        margin-bottom: var(--voltgate-space-3);
      }
      .mobile-head span {
        color: var(--voltgate-color-muted);
        font-size: var(--voltgate-font-size-hint);
      }
    `,
  ];
  /** Addon aus `#/devices/new/<addon>`, sonst leer */
  declare addon: string;
  declare state: AddState;
  declare types: DeviceTypeInfo[];
  declare addons: AddonInfo[];
  declare devices: DeviceInfo[];
  declare assets: Asset[];
  declare house: HouseInfo | undefined;
  declare offers: MarketplaceDeviceType[];
  declare offerErrors: MarketplaceCatalogError[];
  declare offersError: string;
  declare error: string;
  private readonly media = new WideController(this);
  private preselected = false;

  constructor() {
    super();
    new StoreController(this);
    this.addon = "";
    Object.assign(this, { state: { step: 0 }, types: [], addons: [], devices: [], assets: [] });
    Object.assign(this, { house: undefined, offers: [], offerErrors: [] });
    Object.assign(this, { offersError: "", error: "" });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  override render() {
    return html`<voltgate-dialog
      open
      width="640"
      ?full=${!this.media.wide}
      heading=${t("shell.devices.add.title")}
      @voltgate-close=${this.close}
    >
      ${this.media.wide ? this.renderSteps() : this.renderMobileHead()} ${this.renderStep()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
    </voltgate-dialog>`;
  }

  private renderSteps() {
    const steps = STEPS.map(
      (step, index) => `${index + 1} · ${t(`shell.devices.add.step.${step}`)}`,
    );
    return html`<voltgate-steps
      .steps=${steps}
      .current=${this.state.step}
      label=${t("shell.devices.add.steps")}
    ></voltgate-steps>`;
  }

  /** Telefon: „‹ Zurück“ (im ersten Schritt zur Liste) und „Schritt n von 3“ */
  private renderMobileHead() {
    const step = t("shell.devices.add.stepOf", { n: this.state.step + 1, count: STEPS.length });
    return html`<div class="mobile-head">
      <voltgate-button
        variant="link"
        size="sm"
        icon="chev-l"
        data-testid="sheet-back"
        @click=${this.goBack}
        >${t("shell.devices.add.back")}</voltgate-button
      >
      <span data-testid="step-of">${step}</span>
    </div>`;
  }

  private renderStep() {
    const { step, choice, draft } = this.state;
    if (step === 1 && choice) return this.renderConnection(choice);
    if (step === 2 && choice && draft) return this.renderPlace(choice, draft);
    return html`<voltgate-add-pick
      .types=${this.types}
      .addons=${this.addons}
      .offers=${this.offers}
      .offerErrors=${this.offerErrors}
      .offersError=${this.offersError}
      .open=${this.addon}
      @voltgate-pick=${(event: CustomEvent<PickDetail>) => void this.pick(event.detail)}
    ></voltgate-add-pick>`;
  }

  private renderConnection(choice: Choice) {
    return html`<voltgate-connection-form
      .type=${choice.type}
      .name=${choice.name}
      .values=${choice.values}
      .result=${choice.result}
      .host=${choice.host}
      .deviceOptions=${this.devices.map((d) => ({ value: d.id, label: d.name, provides: d.provides }))}
      @voltgate-connected=${(event: CustomEvent<Draft>) => this.connected(event.detail)}
      @voltgate-back=${this.goBack}
    ></voltgate-connection-form>`;
  }

  private renderPlace(choice: Choice, draft: Draft) {
    return html`<voltgate-asset-form
      .draft=${draft}
      .suggested=${choice.type.assets ?? []}
      .assets=${this.assets}
      .rooms=${this.house?.rooms ?? []}
      .floors=${this.house?.floors ?? []}
      .circuits=${this.house?.circuits ?? []}
      @voltgate-assets-created=${(event: CustomEvent<{ assets: Asset[] }>) =>
        this.created(event.detail.assets)}
      @voltgate-back=${this.goBack}
    ></voltgate-asset-form>`;
  }

  /** Typ aus Schritt 1; nach einer Installation erst die Typen neu laden */
  private async pick(detail: PickDetail): Promise<void> {
    if (detail.reload) await this.load();
    const type = this.types.find(
      (each) => each.addon === detail.addon && each.type === detail.type,
    );
    if (!type) {
      this.error = t("shell.devices.add.typeMissing", { type: detail.type });
      return;
    }
    this.error = "";
    this.state = pick(choiceOf(type, (key) => t(key), detail.entry));
  }

  private connected(draft: Draft): void {
    this.state = connect(this.state, draft);
  }

  private readonly goBack = () => {
    if (this.state.step === 0) this.close();
    else this.state = back(this.state);
  };

  private created(assets: Asset[]): void {
    this.dispatchEvent(new Event("voltgate-devices-changed", { bubbles: true, composed: true }));
    const [first] = assets;
    navigate(first ? devicePath(first.id) : DEVICES_PATH);
  }

  private readonly close = () => navigate(DEVICES_PATH);

  /** Daten aller Schritte; die Angebote getrennt, ein Fehler dort ist nur ein Hinweis */
  private load(): Promise<void> {
    return guarded(this, async () => {
      const [types, addons, devices, assets, house] = await Promise.all([
        api<DeviceTypeList>("/api/v1/device-types"),
        api<AddonList>("/api/v1/addons"),
        api<DeviceList>("/api/v1/devices"),
        api<AssetList>("/api/v1/assets"),
        api<HouseInfo>("/api/v1/house"),
        this.loadOffers(),
      ]);
      Object.assign(this, { types: types.types, addons: addons.addons, devices: devices.devices });
      Object.assign(this, { assets: assets.assets, house });
      this.preselect();
    });
  }

  /** Einmal nach dem ersten Laden: ein einziger Typ des Addons → gleich Schritt 2 */
  private preselect(): void {
    if (this.preselected || !this.addon) return;
    this.preselected = true;
    const types = this.types.filter((type) => type.addon === this.addon);
    const [only] = types;
    if (types.length === 1 && only) this.state = pick(choiceOf(only, (key) => t(key)));
  }

  /** Fehlergrenze der Marketplace-Typen */
  private async loadOffers(): Promise<void> {
    try {
      const list = await api<MarketplaceDeviceTypeList>("/api/v1/marketplace/device-types");
      Object.assign(this, { offers: list.types, offerErrors: list.errors, offersError: "" });
    } catch (err) {
      Object.assign(this, { offers: [], offerErrors: [], offersError: errorText(err) });
    }
  }
}

customElements.define("voltgate-add-dialog", AddDialog);
