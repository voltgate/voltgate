// Stile des Energieflusses: Sonne glüht bei PV, Segmente der Batterie beim Laden und Entladen, Fokus auf
// „Verbrauch“ (Netz bleibt stehen und wird kleiner, PV, Batterie und Mittelpunkt rücken klein zusammen,
// Verbrauch rückt nach links, rechts erscheinen die Geräte). Die Verschiebungen gelten im SVG-Koordinatensystem
// (viewBox 580 breit, Diagramm um 55 eingerückt); „Weniger Bewegung“ schaltet alle Animationen ab.
import { css } from "lit";

export const flowStyles = css`
  :host {
    display: block;
  }
  .wrap {
    position: relative;
    max-width: 470px;
    margin: 0 auto;
  }
  .wrap.interactive {
    max-width: 580px;
  }
  svg {
    display: block;
    width: 100%;
    font-family: var(--voltgate-font-family);
  }
  .label {
    fill: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-meta);
  }
  .sub {
    fill: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-hint);
  }
  .value {
    fill: var(--voltgate-color-text);
    font-size: var(--voltgate-font-size-md);
    font-weight: var(--voltgate-font-weight-heavy);
    font-variant-numeric: tabular-nums;
  }
  .value.outdated {
    fill: var(--voltgate-color-muted);
  }
  .state {
    fill: var(--voltgate-color-muted);
    font-size: var(--voltgate-font-size-meta);
    font-weight: var(--voltgate-font-weight-normal);
  }
  .badge {
    fill: var(--voltgate-color-on-primary);
    font-size: var(--voltgate-font-size-caption);
    font-weight: var(--voltgate-font-weight-heavy);
  }
  .device-name {
    fill: var(--voltgate-color-text);
    font-size: var(--voltgate-font-size-meta);
    font-weight: var(--voltgate-font-weight-bold);
  }
  .device-value {
    fill: var(--voltgate-color-text);
    font-size: var(--voltgate-font-size-meta);
    font-weight: var(--voltgate-font-weight-heavy);
    font-variant-numeric: tabular-nums;
  }

  /* Sonne: Lichthof und Atmen, solange PV erzeugt */
  .halo,
  .sun,
  .seg {
    transform-box: fill-box;
    transform-origin: center;
  }
  .halo {
    opacity: 0;
  }
  .pv-on .halo {
    animation: glow 2.4s ease-out infinite;
  }
  .pv-on .sun {
    animation: breathe 2.4s ease-in-out infinite;
  }
  .wrap:not(.pv-on) .sun {
    opacity: 0.45;
  }

  /* Batterie: vier Segmente */
  .seg {
    opacity: 0.15;
  }
  .seg-on,
  .seg-draining {
    opacity: 1;
  }
  .seg-filling {
    animation: fill 1.1s ease-in infinite;
  }
  .seg-draining {
    animation: drain 1.1s ease-out infinite;
  }

  /* Fokus auf „Verbrauch“ */
  .mv {
    transform-box: fill-box;
    transform-origin: center;
    transition: transform 0.45s ease;
  }
  .line-pv {
    transform-origin: 50% 100%;
  }
  .line-battery {
    transform-origin: 50% 0%;
  }
  .line-grid,
  .line-consumption {
    transform-origin: 0% 50%;
  }
  .focus .line-pv,
  .focus .line-battery {
    transform: translate(-80px, 0) scaleY(0.622);
  }
  .focus .line-grid {
    transform: scaleX(0.515);
  }
  .focus .line-consumption {
    transform: translate(-80px, 0) scaleX(0.594);
  }
  .focus .hub {
    transform: translate(-80px, 0);
  }
  .focus .arrow-pv {
    transform: translate(-80px, 7px);
  }
  .focus .arrow-battery {
    transform: translate(-80px, -8px);
  }
  .focus .arrow-grid {
    transform: translate(-47px, 0);
  }
  .focus .node-pv {
    transform: translate(-80px, 28px) scale(0.6);
  }
  .focus .node-battery {
    transform: translate(-80px, -28px) scale(0.6);
  }
  .focus .node-grid {
    transform: scale(0.6);
  }
  .focus .node-consumption {
    transform: translate(-147px, 0);
  }
  .focus .node-consumption .ring {
    fill: var(--voltgate-color-tint-primary);
    stroke-width: 4;
  }
  .aside {
    transition: opacity 0.25s ease;
  }
  .focus .aside {
    opacity: 0;
  }
  .devices {
    opacity: 0;
    transition: opacity 0.25s ease;
  }
  .focus .devices {
    opacity: 1;
    transition: opacity 0.3s ease 0.25s;
  }

  /* Klickfläche nur auf dem Ring (Position in % der viewBox 580 × 266) */
  button {
    position: absolute;
    left: 72.93%;
    top: 34.59%;
    width: 11.03%;
    height: 24.06%;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
    transition: left 0.45s ease;
  }
  button:hover {
    background: color-mix(in srgb, var(--voltgate-color-home) 8%, transparent);
  }
  button:focus-visible {
    outline: 2px solid var(--voltgate-color-primary);
    outline-offset: 3px;
  }
  .focus button {
    left: 47.59%;
  }

  @keyframes glow {
    from {
      transform: scale(1);
      opacity: 0.6;
    }
    to {
      transform: scale(1.5);
      opacity: 0;
    }
  }
  @keyframes breathe {
    50% {
      transform: scale(1.12);
    }
  }
  @keyframes fill {
    from {
      opacity: 0.15;
    }
    to {
      opacity: 1;
    }
  }
  @keyframes drain {
    from {
      opacity: 1;
    }
    to {
      opacity: 0.15;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    * {
      animation: none !important;
      transition: none !important;
    }
  }
`;
