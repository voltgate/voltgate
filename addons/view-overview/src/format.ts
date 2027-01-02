// Zahlen der Übersicht in der Sprache der Shell: Leistung, Energie, Preis und Prozent
import { formatValue } from "@voltgate/ui";
import type { KpiFormat } from "./kpis.js";

/** „3,7 kW“ bzw. „640 W“ */
export function powerText(watts: number, locale: string): string {
  const { number, unit } = formatValue(watts, "W", locale);
  return `${number} ${unit}`;
}

export function energyText(wh: number, locale: string): string {
  const { number, unit } = formatValue(wh, "Wh", locale);
  return `${number} ${unit}`;
}

export function percentText(value: number, locale: string): string {
  return `${formatValue(value, "", locale).number} %`;
}

export function kpiFormat(locale: string): KpiFormat {
  const digits = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
  const twoDigits = new Intl.NumberFormat(locale, digits);
  return {
    power: (watts) => powerText(watts, locale),
    energy: (wh) => energyText(wh, locale),
    price: (ct) => `${formatValue(ct, "", locale, 1).number} ct`,
    feedIn: (ct) => `${twoDigits.format(ct)} ct`,
  };
}
