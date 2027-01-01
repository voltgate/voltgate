// Modaler Dialog („.a-modal“) auf Basis von `<dialog>` (Fokus-Falle und Escape über `showModal()`);
// unter 900 px ein unten angedocktes Sheet mit Griff („.a-sheet“), mit `full` über die ganze Höhe.
// Der Kopf nimmt zusätzlich `icon` (links), `subheading` (Zeile unter dem Titel) und `status` (vor
// „Schließen“, als Sheet in einer eigenen Zeile darunter) auf; leere Slots belegen keinen Platz.
// Schließt der Nutzer (Escape, Knopf „Schließen“, Klick neben den Dialog), meldet das Element
// `voltgate-close`. Die Rolle `dialog`
// trägt das Element selbst, solange es offen ist: So gehört der geslottete Inhalt (Knöpfe, Formulare)
// auch für Screenreader und Tests zum Dialog.
import { css, html, LitElement, nothing, type PropertyValues } from "lit";
import { defineElement } from "./define.js";
import { uiTexts } from "./texts.js";
import "./voltgate-icon.js";

export class VoltgateDialog extends LitElement {
  static override properties = {
    open: { type: Boolean, reflect: true },
    heading: { type: String },
    width: { type: Number },
    full: { type: Boolean, reflect: true },
  };
  declare open: boolean;
  declare heading: string;
  /** Breite auf dem Desktop in px, Standard 640 */
  declare width: number;
  /** Unter 900 px über die ganze Höhe (Abläufe in Schritten) */
  declare full: boolean;

  static override styles = css`
    :host {
      display: contents;
    }
    dialog {
      box-sizing: border-box;
      width: min(var(--width, 640px), calc(100vw - 2 * var(--voltgate-space-4)));
      max-height: calc(100vh - 2 * var(--voltgate-space-6));
      padding: 20px 24px;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-modal);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
    }
    dialog::backdrop {
      background: var(--voltgate-color-overlay);
    }
    .head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 12px;
    }
    .title {
      flex: 1;
      min-width: 0;
    }
    h2 {
      margin: 0;
      font-size: var(--voltgate-font-size-dialog-title);
      font-weight: var(--voltgate-font-weight-bold);
    }
    .rich {
      gap: 12px;
      margin-bottom: 20px;
    }
    .rich h2,
    .subheading {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .subheading {
      color: var(--voltgate-color-muted);
      font-size: var(--voltgate-font-size-meta);
      font-variant-numeric: tabular-nums;
      line-height: 1.4;
    }
    .status {
      display: flex;
      flex: none;
    }
    .close {
      display: inline-flex;
      padding: 4px;
      border: none;
      border-radius: var(--voltgate-radius-control);
      background: none;
      color: var(--voltgate-color-muted);
      cursor: pointer;
    }
    .close:focus-visible {
      outline: 3px solid var(--voltgate-color-focus-ring);
    }
    .grab {
      display: none;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 16px;
    }
    [hidden] {
      display: none;
    }
    @media (max-width: 899px) {
      dialog {
        width: 100%;
        max-width: 100%;
        max-height: 85vh;
        margin: auto 0 0;
        padding: 10px 18px calc(18px + env(safe-area-inset-bottom));
        border-width: 1px 0 0;
        border-radius: var(--voltgate-radius-lg) var(--voltgate-radius-lg) 0 0;
      }
      .grab {
        display: block;
        width: 40px;
        height: 5px;
        margin: 0 auto 12px;
        border-radius: var(--voltgate-radius-full);
        background: var(--voltgate-color-control-off);
      }
      .head {
        flex-wrap: wrap;
      }
      .status {
        order: 1;
        flex-basis: 100%;
      }
      :host([full]) dialog {
        height: 100%;
        max-height: 100%;
        border-radius: 0;
      }
      :host([full]) .grab {
        display: none;
      }
    }
    @media (pointer: coarse) {
      .close {
        min-width: var(--voltgate-layout-touch);
        min-height: var(--voltgate-layout-touch);
        align-items: center;
        justify-content: center;
      }
    }
  `;

  constructor() {
    super();
    this.open = false;
    this.heading = "";
    this.width = 640;
    this.full = false;
  }

  override render() {
    return html`<dialog
      role="none"
      style="--width: ${Number(this.width) || 640}px"
      @close=${this.onClose}
      @click=${this.onBackdrop}
    >
      <div class="grab" aria-hidden="true"></div>
      ${this.renderHead()}
      <slot></slot>
      <div class="actions" ?hidden=${!this.hasSlotted("actions")}>
        ${this.renderSlot("actions")}
      </div>
    </dialog>`;
  }

  private renderHead() {
    const rich = this.hasSlotted("subheading");
    return html`<div class="head ${rich ? "rich" : ""}">
      ${this.renderSlot("icon")}
      <div class="title">
        ${this.heading ? html`<h2>${this.heading}</h2>` : nothing}
        <div class="subheading" ?hidden=${!rich}>${this.renderSlot("subheading")}</div>
      </div>
      <div class="status" ?hidden=${!this.hasSlotted("status")}>${this.renderSlot("status")}</div>
      <button class="close" type="button" aria-label=${uiTexts().close} @click=${this.dismiss}>
        <voltgate-icon name="x" size="18"></voltgate-icon>
      </button>
    </div>`;
  }

  private renderSlot(name: string) {
    return html`<slot name=${name} @slotchange=${() => this.requestUpdate()}></slot>`;
  }

  protected override updated(changed: PropertyValues<this>): void {
    this.updateRole();
    if (!changed.has("open")) return;
    const dialog = this.dialog();
    if (this.open && !dialog.open) dialog.showModal();
    if (!this.open && dialog.open) dialog.close();
  }

  /** Rolle, Modalität und Name am Element, nur solange der Dialog offen ist */
  private updateRole(): void {
    const attributes = { role: "dialog", "aria-modal": "true", "aria-label": this.heading };
    for (const [name, value] of Object.entries(attributes)) {
      if (this.open && value) this.setAttribute(name, value);
      else this.removeAttribute(name);
    }
  }

  private dialog(): HTMLDialogElement {
    return this.renderRoot.querySelector("dialog") as HTMLDialogElement;
  }

  /** Schließen durch den Nutzer (Knopf, Escape, Klick neben den Dialog) */
  private dismiss(): void {
    this.dialog().close();
  }

  /** `close` kommt auch nach Escape; nur ein Schließen durch den Nutzer meldet `voltgate-close` */
  private onClose(): void {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new CustomEvent("voltgate-close", { bubbles: true, composed: true }));
  }

  /** Ein Klick auf den Hintergrund trifft das `<dialog>` selbst, aber außerhalb seines Rahmens */
  private onBackdrop(event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    const box = this.dialog().getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    if (!inside) this.dismiss();
  }

  /** Inhalt im benannten Slot? Leere Bereiche bleiben ausgeblendet */
  private hasSlotted(name: string): boolean {
    return [...this.children].some((child) => child.slot === name);
  }
}

defineElement("voltgate-dialog", VoltgateDialog);
