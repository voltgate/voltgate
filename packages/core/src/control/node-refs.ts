// Felder `nodeRef` prüfen: jede ID muss ein Knoten des geforderten Typs sein. Gemeinsam für die Config
// von Strategie-Zielen und die Settings der Speicher (`checkSettingValues` prüft nur die Form).
import type { FieldError } from "@voltgate/sdk/internal";
import type { NodeType, SettingsSchema, SettingValues } from "@voltgate/sdk/schema";

/** Knoten, gegen die geprüft wird (nur ID und Typ) */
export interface NodeRefTarget {
  id: string;
  type: NodeType;
}

/** Fehler `option` je Feld, dessen IDs nicht alle bekannte Knoten des Typs `nodeType` sind */
export function nodeRefErrors(
  schema: SettingsSchema,
  values: SettingValues,
  nodes: readonly NodeRefTarget[],
): Record<string, FieldError> {
  const errors: Record<string, FieldError> = {};
  for (const field of schema.fields) {
    if (field.type !== "nodeRef" || values[field.key] === undefined) continue;
    const value = values[field.key];
    const ids = Array.isArray(value) ? value : [value];
    const known = (id: unknown) => nodes.some((n) => n.id === id && n.type === field.nodeType);
    if (!ids.every(known)) errors[field.key] = { code: "option" };
  }
  return errors;
}
