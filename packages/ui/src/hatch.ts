// Schraffur für Zeiträume ohne bekannte Preise, gleich in der Strompreiskarte der Übersicht und in
// der Vorschau des Gerätedetails (Gleiches gleich darstellen)
import { css } from "lit";

/** Hintergrund `background: ${pendingHatch}` */
export const pendingHatch = css`repeating-linear-gradient(
  135deg,
  var(--voltgate-color-surface-sunken) 0 6px,
  var(--voltgate-color-neutral-subtle) 6px 12px
)`;
