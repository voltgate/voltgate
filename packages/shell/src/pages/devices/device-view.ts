// Anzeige von Geräten und Datenpunkten: Hauptwert, Wert mit Einheit, Qualität, Live-Zwischenspeicher
import type {
  CapabilityDef,
  DatapointDef,
  DatapointEntry,
  DeviceState,
  Quality,
} from "@voltgate/sdk/schema";
import { formatValue, type BadgeVariant } from "@voltgate/ui";
import { html, nothing, type TemplateResult } from "lit";
import { store, t } from "../../store.js";

export const QUALITY_VARIANT: Record<Quality, BadgeVariant> = {
  good: "success",
  stale: "warning",
  error: "danger",
};

export const STATE_VARIANT: Record<DeviceState, BadgeVariant> = {
  ok: "success",
  error: "danger",
  disabled: "neutral",
  offline: "warning",
};

/** Reihenfolge, in der ein Datenpunkt als Hauptwert eines Geräts gilt */
const MAIN_DATAPOINTS: readonly [string, string][] = [
  ["meter.power@1", "power"],
  ["battery@1", "soc"],
  ["charger@1", "status"],
  ["switch@1", "on"],
  ["forecast.pv@1", "remainingToday"],
];

export function mainEntry(entries: DatapointEntry[]): DatapointEntry | undefined {
  for (const [capability, key] of MAIN_DATAPOINTS) {
    const entry = entries.find((each) => each.capability === capability && each.key === key);
    if (entry) return entry;
  }
  return entries[0];
}

const isHttpUrl = (value: unknown): value is string =>
  typeof value === "string" && /^https?:\/\//i.test(value);

const sameCapability = (a: DatapointEntry, b: DatapointEntry) =>
  a.device === b.device && a.capability === b.capability;

/** Link der Quellenangabe (z. B. nach CC BY 4.0): zu `source` die `sourceUrl` derselben Capability, nur http(s) */
export function sourceHref(entries: DatapointEntry[], entry: DatapointEntry): string | null {
  if (entry.key !== "source") return null;
  const url = entries.find((each) => sameCapability(each, entry) && each.key === "sourceUrl");
  return isHttpUrl(url?.value) ? url.value : null;
}

/** Ohne eigene Zeile für `sourceUrl`, wenn es dazu ein `source` gibt (die Quelle trägt dann den Link) */
export function shownEntries(entries: DatapointEntry[]): DatapointEntry[] {
  const hasSource = (entry: DatapointEntry) =>
    entries.some((each) => sameCapability(each, entry) && each.key === "source");
  return entries.filter((entry) => entry.key !== "sourceUrl" || !hasSource(entry));
}

/** Wert wie `valueTemplate`, die Quelle als Link auf `sourceUrl` */
export function entryTemplate(
  entries: DatapointEntry[],
  entry: DatapointEntry,
  def?: DatapointDef,
): TemplateResult {
  const href = sourceHref(entries, entry);
  if (href === null) return valueTemplate(entry, def);
  return html`<a href=${href} target="_blank" rel="noopener noreferrer"
    >${valueText(entry, def)}</a
  >`;
}

/** Text für Werte ohne Zahl: an/aus, übersetzte Aufzählung, Liste, Anzahl Zeitfenster */
export function valueText(entry: DatapointEntry, def?: DatapointDef): string {
  const { value } = entry;
  if (typeof value === "boolean") return t(value ? "shell.devices.on" : "shell.devices.off");
  if (def?.type === "enum") return translated(`core.value.${entry.key}.${String(value)}`, value);
  if (def?.type === "slots" && Array.isArray(value))
    return t("shell.devices.slots", { count: value.length });
  if (Array.isArray(value)) return value.join(" / ");
  return String(value);
}

export function valueTemplate(entry: DatapointEntry, def?: DatapointDef): TemplateResult {
  if (typeof entry.value === "number" && def?.type !== "enum") {
    return html`<voltgate-value
      .value=${entry.value}
      unit=${entry.unit ?? ""}
      .decimals=${entry.unit === "A" || entry.unit === "ct/kWh" ? 1 : undefined}
    ></voltgate-value>`;
  }
  return html`<span>${valueText(entry, def)}</span>`;
}

/** Wert als Text mit Einheit, z. B. für Zeilen ohne Elemente („28,4 ct/kWh“) */
export function valuePlain(entry: DatapointEntry, def?: DatapointDef): string {
  if (typeof entry.value !== "number" || def?.type === "enum") return valueText(entry, def);
  const decimals = entry.unit === "A" || entry.unit === "ct/kWh" ? 1 : undefined;
  const value = formatValue(entry.value, entry.unit ?? "", store.i18n.locale, decimals);
  return `${value.number} ${value.unit}`.trim();
}

/** Badge nur bei schlechter Qualität; `good` braucht keinen Hinweis */
export function qualityBadge(quality: Quality) {
  if (quality === "good") return nothing;
  return html`<voltgate-badge variant=${QUALITY_VARIANT[quality]} data-quality=${quality}
    >${t(`core.quality.${quality}`)}</voltgate-badge
  >`;
}

export function datapointDef(
  capabilities: CapabilityDef[],
  entry: Pick<DatapointEntry, "capability" | "key">,
): DatapointDef | undefined {
  const capability = capabilities.find((each) => each.id === entry.capability);
  return capability?.datapoints.find((each) => each.key === entry.key);
}

export function capabilityName(capabilities: CapabilityDef[], id: string): string {
  const capability = capabilities.find((each) => each.id === id);
  return capability ? t(capability.name) : id;
}

function translated(key: string, fallback: unknown): string {
  const text = t(key);
  return text === key ? String(fallback) : text;
}

/** Letzter Stand aller Datenpunkte aus dem WS-Thema `datapoints` (Snapshot, dann Änderungen) */
export class DatapointCache {
  private readonly entries = new Map<string, DatapointEntry>();

  /** Übernimmt die Meldung; true, wenn sich die Qualität eines Datenpunkts geändert hat */
  apply(list: DatapointEntry[]): boolean {
    let qualityChanged = false;
    for (const entry of list) {
      const id = `${entry.device}\n${entry.capability}\n${entry.key}`;
      const previous = this.entries.get(id);
      if (previous && previous.quality !== entry.quality) qualityChanged = true;
      this.entries.set(id, entry);
    }
    return qualityChanged;
  }

  forDevice(device: string): DatapointEntry[] {
    return [...this.entries.values()].filter((entry) => entry.device === device);
  }
}
