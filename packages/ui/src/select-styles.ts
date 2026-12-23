// Auswahlfelder (`<select>`) für Shadow-Roots von Shell, voltgate-form und Views; nach den eigenen
// Grundregeln für `select` einbinden. Chevron mit Abstand zum Rand; wo der Browser `appearance: base-select`
// kann, öffnet die Liste unter dem Feld (über dem Feld nur ohne Platz) im Look der App, sonst bleibt die
// Liste des Systems.
import { css } from "lit";

export const selectStyles = css`
  /* Ohne base-select: Chevron aus zwei Verläufen, damit er die Farbe des Themes übernimmt */
  select {
    appearance: none;
    padding-right: 34px;
    background-image:
      linear-gradient(
        45deg,
        transparent calc(50% - 1px),
        var(--voltgate-color-muted) calc(50% - 1px) calc(50% + 0.8px),
        transparent calc(50% + 0.8px)
      ),
      linear-gradient(
        -45deg,
        transparent calc(50% - 1px),
        var(--voltgate-color-muted) calc(50% - 1px) calc(50% + 0.8px),
        transparent calc(50% + 0.8px)
      );
    background-position:
      right 17px center,
      right 12px center;
    background-size: 5px 5px;
    background-repeat: no-repeat;
  }
  @supports (appearance: base-select) {
    select,
    ::picker(select) {
      appearance: base-select;
    }
    /* base-select richtet die Breite nach dem gewählten Eintrag; die Mindestbreite hält kurze Felder ruhig */
    select {
      display: inline-flex;
      align-items: center;
      min-width: 10rem;
      padding-right: 10px;
      background-image: none;
    }
    select:disabled {
      color: var(--voltgate-color-muted);
      background-color: var(--voltgate-color-neutral-subtle);
    }
    select::picker-icon {
      content: "";
      width: 16px;
      height: 16px;
      background-color: var(--voltgate-color-muted);
      mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='m6 9 6 6 6-6' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")
        center / 16px no-repeat;
      transition: rotate 0.15s;
    }
    select:open::picker-icon {
      rotate: 180deg;
    }
    /* Erst unter dem Feld, nur ohne Platz darüber (Chrome wählt sonst die Seite mit mehr Platz). Die
       Obergrenze lässt die Liste auf eine Seite passen, statt sie unten auf wenige Pixel zu stauchen */
    ::picker(select) {
      position-try-order: normal;
      max-block-size: min(20rem, 45vh);
      margin-block: 4px;
      padding: 4px;
      border: 1px solid var(--voltgate-color-border);
      border-radius: var(--voltgate-radius-control);
      background: var(--voltgate-color-surface);
      color: var(--voltgate-color-text);
      box-shadow: 0 8px 24px rgb(0 0 0 / 14%);
    }
    option {
      gap: 8px;
      min-height: 34px;
      padding: 0 10px;
      border-radius: var(--voltgate-radius-sm);
      font-size: var(--voltgate-font-size-sm);
    }
    option:hover,
    option:focus-visible {
      background: var(--voltgate-color-neutral-subtle);
      outline: none;
    }
    option:checked {
      background: var(--voltgate-color-tint-primary);
      color: var(--voltgate-color-primary);
      font-weight: 600;
    }
    option::checkmark {
      order: 1;
      margin-left: auto;
      content: "";
      width: 16px;
      height: 16px;
      background-color: currentColor;
      mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M4 12.5l5 5L20 6.5' fill='none' stroke='black' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")
        center / 16px no-repeat;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    select::picker-icon {
      transition: none;
    }
  }
`;
