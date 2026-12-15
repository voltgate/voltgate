// Zahlen mit Einheit in der Sprache des Nutzers; W/Wh ab 1000 als kW/kWh

export interface FormattedValue {
  number: string;
  unit: string;
}

const SCALED: Record<string, string> = { W: "kW", Wh: "kWh" };

/** `null`/`undefined` → „–“; `decimals` gilt nach der Skalierung (Standard: 0 bzw. 1 bei kW) */
export function formatValue(
  value: number | null | undefined,
  unit = "",
  locale = "de",
  decimals?: number,
): FormattedValue {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { number: "–", unit };
  }
  const scaled = unit in SCALED && Math.abs(value) >= 1000;
  const shown = scaled ? value / 1000 : value;
  const digits = decimals ?? (scaled ? 1 : 0);
  const number = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(shown);
  return { number, unit: scaled ? SCALED[unit] : unit };
}
