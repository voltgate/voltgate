// Dialog mit Release-Hinweisen (Core-Update, Addon-Updates): Text nur als Klartext gebunden, auch wenn
// er aus einem Katalog stammt; `voltgate-close` des inneren Dialogs kommt beim Aufrufer an
import { css, html, LitElement } from "lit";

export class ReleaseNotesDialog extends LitElement {
  static override properties = {
    open: { type: Boolean },
    heading: { type: String },
    notes: { type: String },
  };
  static override styles = css`
    pre {
      margin: 0;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      font: inherit;
    }
  `;
  declare open: boolean;
  declare heading: string;
  declare notes: string;

  constructor() {
    super();
    Object.assign(this, { open: false, heading: "", notes: "" });
  }

  override render() {
    return html`<voltgate-dialog ?open=${this.open} heading=${this.heading}>
      <pre data-testid="release-notes">${this.notes}</pre>
    </voltgate-dialog>`;
  }
}

customElements.define("voltgate-release-notes-dialog", ReleaseNotesDialog);
