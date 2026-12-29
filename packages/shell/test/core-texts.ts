// Deutsche Texte des Cores im i18n-Speicher: Die Shell bündelt nur ihre eigenen und lädt die des Cores
// sonst über die API; ohne sie fällt `apiErrorText` in Unit-Tests auf `message` zurück
import { flattenMessages, type MessageCatalog } from "@voltgate/sdk/internal";
import coreDe from "../../core/i18n/de.json?raw";
import shellDe from "../i18n/de.json";
import { store } from "../src/store.js";

/** Stellt die Shell auf Deutsch samt Texten des Cores; liefert das Zurücksetzen */
export function useCoreTexts(): () => void {
  const i18n = store.i18n as unknown as { catalog: MessageCatalog; locale: string };
  const { catalog, locale } = i18n;
  const core = flattenMessages(JSON.parse(coreDe), "core");
  i18n.catalog = { ...catalog, de: { ...flattenMessages(shellDe, "shell"), ...core } };
  i18n.locale = "de";
  return () => Object.assign(i18n, { catalog, locale });
}
