// Pfeiltasten in Radiogruppen: nächste bzw. vorige Option, am Ende wieder von vorn
const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Wert der Option nach einer Pfeiltaste, `null` bei anderen Tasten oder ohne Optionen */
export function radioStep(event: KeyboardEvent, values: readonly string[], current: string) {
  const step = STEPS[event.key];
  if (step === undefined || values.length === 0) return null;
  event.preventDefault();
  const index = values.indexOf(current);
  return values[(index + step + values.length) % values.length] ?? null;
}
