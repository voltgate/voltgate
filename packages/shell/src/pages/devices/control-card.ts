// Karte „Regelung“ im Gerätedetail. Verbraucher: Priorität („Nr. 2 von 7“, „Reihenfolge ändern“ →
// `voltgate-order`), Einschalten ab, Mindestlaufzeit, Ohne Messwerte, Handschaltung und Grenzen auf
// dem Pfad; „Bearbeiten“ (Admin) mit den Regelparametern. Speicher: Settings aus
// `STORAGE_SETTINGS_SCHEMA` (Vorrang bis Ladestand, Halten, solange läuft, unter „Erweitert“
// Kapazität, Reserve, Reserve aus dem Netz halten, Ladeleistung, Phasen), Lesansicht aus `storage-model.ts`
// mit den Werten des Geräts, „Bearbeiten“ über `voltgate-form`.
import { consumerSettingsSchema, type StorageReadings } from "@voltgate/sdk/internal";
import {
  STORAGE_SETTINGS_SCHEMA,
  type Asset,
  type AssetUpdateBody,
  type ConsumerDetail,
  type ConsumerStatus,
  type SettingValues,
} from "@voltgate/sdk/schema";
import { controlledConsumers } from "@voltgate/sdk/view";
import { formatValue, type FormErrors, type NodeOption, type VoltgateForm } from "@voltgate/ui";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { cardStyles } from "../../card-styles.js";
import { fieldErrorsOf, guarded, guardedOnce, type GuardOptions } from "../../errors.js";
import { store, StoreController, t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { formValues } from "./consumer-model.js";
import { durationText } from "./device-model.js";
import { storageRows } from "./storage-model.js";

const NS = "shell.devices.control";

function watts(value: number): string {
  const formatted = formatValue(value, "W", store.i18n.locale);
  return `${formatted.number} ${formatted.unit}`;
}

/** Einschaltschwelle aus dem Core mit Herkunft; ohne „Schalten erlauben“ „–“ */
function thresholdText(threshold: ConsumerStatus["threshold"]): string {
  if (threshold === null) return "–";
  const { basis } = threshold;
  if (threshold.watts === null) return t(`${NS}.unknown`);
  const power = watts(threshold.watts);
  return basis === "learned" || basis === "charger" ? t(`${NS}.${basis}`, { power }) : power;
}

export class DeviceControlCard extends LitElement {
  static override properties = {
    asset: { attribute: false },
    consumer: { attribute: false },
    consumers: { attribute: false },
    nodes: { attribute: false },
    readings: { attribute: false },
    settings: { state: true },
    editing: { state: true },
    errors: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = [pageStyles, cardStyles];
  declare asset: Asset;
  declare consumer: ConsumerStatus | undefined;
  declare consumers: ConsumerStatus[];
  /** Knoten des Baums für „Halten, solange läuft“ (das Formular zeigt nur Verbraucher) */
  declare nodes: NodeOption[];
  /** Gemeldete Kapazität und Reserve des Speichers mit Qualität `good` */
  declare readings: StorageReadings;
  declare settings: SettingValues | undefined;
  declare editing: boolean;
  declare errors: FormErrors;
  declare busy: boolean;
  declare error: string;

  constructor() {
    super();
    new StoreController(this);
    Object.assign(this, {
      consumers: [],
      nodes: [],
      readings: {},
      settings: undefined,
      editing: false,
      errors: {},
      busy: false,
      error: "",
    });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.asset.function === "consumer") void this.loadSettings();
  }

  private admin(): boolean {
    return store.info?.session.scope === "admin";
  }

  override render() {
    const storage = this.asset.function === "storage";
    return html`<voltgate-card heading=${t(`${NS}.title`)} data-testid="control">
      ${
        this.admin()
          ? html`<voltgate-button
              slot="actions"
              size="sm"
              icon="edit"
              @click=${() => (this.editing = true)}
              >${t(`${NS}.edit`)}</voltgate-button
            >`
          : nothing
      }
      ${storage ? this.renderStorage() : this.renderConsumer()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${this.editing ? this.renderEdit(storage) : nothing}
    </voltgate-card>`;
  }

  private renderStorage() {
    const names = new Map(this.nodes.map((node) => [node.value, node.label]));
    const { settings } = this.asset;
    const view = { settings, names, readings: this.readings, t, locale: store.i18n.locale };
    const rows = storageRows(view);
    return html`<dl class="dl">
      ${rows.map(
        (row) =>
          html`<dt>${row.label}</dt>
            <dd data-testid=${row.key}>${row.value}</dd>`,
      )}
    </dl>`;
  }

  private renderConsumer() {
    const consumer = this.consumer;
    const settings = this.settings;
    if (!consumer || !settings) return html`<p class="hint">${t("shell.loading")}</p>`;
    return html`<dl class="dl">
      ${this.renderPriority(consumer)}
      <dt>${t(`${NS}.threshold`)}</dt>
      <dd data-testid="threshold">${thresholdText(consumer.threshold)}</dd>
      <dt>${t(`${NS}.minRuntime`)}</dt>
      <dd>${durationText(Number(settings.minRuntime ?? 0))}</dd>
      <dt>${t(`${NS}.safeState`)}</dt>
      <dd>${t(`core.control.option.safeState.${String(settings.safeState ?? "off")}`)}</dd>
      <dt>${t(`${NS}.onManual`)}</dt>
      <dd>${this.manualPolicyText(settings)}</dd>
      ${this.renderCircuits(consumer)}
    </dl>`;
  }

  private renderCircuits(consumer: ConsumerStatus) {
    if (consumer.circuits.length === 0) return nothing;
    return html`<dt>${t(`${NS}.circuits`)}</dt>
      <dd data-testid="circuits">${consumer.circuits.join(", ")}</dd>`;
  }

  /** „Nr. 2 von 7“ unter den geregelten Verbrauchern, für den Admin mit „Reihenfolge ändern“ */
  private renderPriority(consumer: ConsumerStatus) {
    const controlled = controlledConsumers(this.consumers);
    const index = controlled.findIndex((each) => each.id === consumer.id);
    if (index < 0) return nothing;
    const order = () =>
      this.dispatchEvent(new CustomEvent("voltgate-order", { bubbles: true, composed: true }));
    return html`<dt>${t(`${NS}.priority`)}</dt>
      <dd data-testid="priority">
        ${t(`${NS}.priorityValue`, { n: index + 1, count: controlled.length })}
        ${
          this.admin()
            ? html`<voltgate-button variant="link" size="sm" @click=${order}
                >${t(`${NS}.changeOrder`)}</voltgate-button
              >`
            : nothing
        }
      </dd>`;
  }

  private manualPolicyText(settings: SettingValues): string {
    const policy = String(settings.onManual ?? "expire");
    const text = t(`core.control.option.onManual.${policy}`);
    if (policy !== "expire") return text;
    return `${text} · ${t(`${NS}.until`, { time: String(settings.expireAt ?? "00:00") })}`;
  }

  private renderEdit(storage: boolean) {
    return html`<voltgate-dialog
      open
      width="560"
      heading=${t(`${NS}.editTitle`, { name: this.asset.name })}
      @voltgate-close=${() => (this.editing = false)}
    >
      ${storage ? this.renderStorageForm() : this.renderConsumerForm()}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-button slot="actions" variant="primary" @click=${this.save}
        >${t(`${NS}.save`)}</voltgate-button
      >
    </voltgate-dialog>`;
  }

  private renderConsumerForm() {
    if (!this.consumer || !this.settings) return nothing;
    return html`<voltgate-form
      .schema=${consumerSettingsSchema(this.consumer.kind)}
      .values=${formValues(this.consumer.kind, this.settings)}
      .errors=${this.errors}
      .t=${t}
    ></voltgate-form>`;
  }

  private renderStorageForm() {
    return html`<voltgate-form
      .schema=${STORAGE_SETTINGS_SCHEMA}
      .values=${this.asset.settings}
      .nodes=${this.nodes}
      .errors=${this.errors}
      .t=${t}
    ></voltgate-form>`;
  }

  private readonly save = () =>
    this.asset.function === "storage" ? this.saveStorage() : this.saveConsumer();

  private async saveConsumer(): Promise<void> {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form?.validate()) return;
    const save = async () => {
      const body = { settings: form.value };
      const detail = await api<ConsumerDetail>(this.path(), { method: "PUT", body });
      Object.assign(this, { settings: detail.settings, errors: {}, editing: false });
    };
    await guardedOnce(this, save, this.markFields);
  }

  /** Settings des Speichers aus dem Formular; Name, Raum und Kreis bleiben */
  private async saveStorage(): Promise<void> {
    const form = this.renderRoot.querySelector<VoltgateForm>("voltgate-form");
    if (!form?.validate()) return;
    const { function: fn, name, icon, room, circuit } = this.asset;
    const body: AssetUpdateBody = { function: fn, name, room, circuit, settings: form.value };
    if (icon !== null) body.icon = icon as AssetUpdateBody["icon"];
    const save = async () => {
      await api(`/api/v1/assets/${this.asset.id}`, { method: "PUT", body });
      Object.assign(this, { errors: {}, editing: false });
      this.dispatchEvent(new Event("voltgate-devices-changed", { bubbles: true, composed: true }));
    };
    await guardedOnce(this, save, this.markFields);
  }

  /** `settings-invalid` markiert die Felder im Formular */
  private readonly markFields: GuardOptions = {
    onError: (err) => (this.errors = fieldErrorsOf(err) ?? this.errors),
  };

  private path(): string {
    return `/api/v1/consumers/${this.asset.id}`;
  }

  private loadSettings(): Promise<void> {
    return guarded(this, async () => {
      this.settings = (await api<ConsumerDetail>(this.path())).settings;
    });
  }
}

customElements.define("voltgate-device-control-card", DeviceControlCard);
