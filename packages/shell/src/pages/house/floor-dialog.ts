// Etage umbenennen: eigener Name oder zurück zum Standardnamen der Ebene; meldet
// `voltgate-house-changed` bzw. beim Schließen `voltgate-close`
import type { Floor } from "@voltgate/sdk/schema";
import { html, LitElement, nothing } from "lit";
import { api } from "../../api.js";
import { guardedOnce } from "../../errors.js";
import { t } from "../../store.js";
import { pageStyles } from "../../styles.js";
import { floorLabel } from "./house-model.js";

export class FloorDialog extends LitElement {
  static override properties = {
    floor: { attribute: false },
    name: { state: true },
    busy: { state: true },
    error: { state: true },
  };
  static override styles = pageStyles;
  declare floor: Floor | null;
  declare name: string;
  declare busy: boolean;
  declare error: string;
  private shown: Floor | null = null;

  constructor() {
    super();
    Object.assign(this, { floor: null, name: "", busy: false, error: "" });
  }

  protected override willUpdate(): void {
    if (this.shown === this.floor) return;
    this.shown = this.floor;
    this.name = this.floor?.name ?? "";
    this.error = "";
  }

  override render() {
    const floor = this.floor;
    if (!floor) return nothing;
    const name = floorLabel(floor.level, floor.name, t).name;
    return html`<voltgate-dialog
      open
      width="420"
      heading=${t("shell.house.floorRename.title", { floor: name })}
      @voltgate-close=${this.close}
    >
      ${this.renderForm(floorLabel(floor.level, null, t).name)}
    </voltgate-dialog>`;
  }

  /** `standard`: Name der Ebene ohne eigenen Namen, als Platzhalter */
  private renderForm(standard: string) {
    return html`<form @submit=${this.submit}>
      <label
        >${t("shell.house.floorRename.name")}
        <input
          name="name"
          maxlength="40"
          placeholder=${standard}
          .value=${this.name}
          @input=${(e: Event) => (this.name = (e.target as HTMLInputElement).value)}
      /></label>
      <p class="hint">${t("shell.house.floorRename.hint", { name: standard })}</p>
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      <voltgate-button variant="primary" type="submit"
        >${t("shell.house.room.apply")}</voltgate-button
      >
    </form>`;
  }

  /** Leerer Name = Standardname */
  private readonly submit = (event: Event) => {
    event.preventDefault();
    const floor = this.floor;
    if (!floor) return;
    void guardedOnce(this, async () => {
      const name = this.name.trim() || null;
      await api(`/api/v1/house/floors/${floor.id}`, { method: "PUT", body: { name } });
      this.dispatchEvent(
        new CustomEvent("voltgate-house-changed", {
          detail: { room: null },
          bubbles: true,
          composed: true,
        }),
      );
    });
  };

  private readonly close = () => {
    this.dispatchEvent(new CustomEvent("voltgate-close"));
  };
}

customElements.define("voltgate-floor-dialog", FloorDialog);
