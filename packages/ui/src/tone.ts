// Farbe aus einem Token-Namen (`pv`, `battery`, `control-off` …) für `style`-Bindungen der Bausteine
const TONE = /^[a-z][a-z-]*$/;

/** `var(--voltgate-color-<tone>)`; nur Token-Namen, damit `tone` keine weiteren Stilregeln einschleust */
export function toneColor(tone: string, fallback = "primary"): string {
  return `var(--voltgate-color-${TONE.test(tone) ? tone : fallback})`;
}
