// Werte aus Formularen (FormData liefert string oder File)

/** Textwert eines Feldes; fehlende Felder und Dateien ergeben "" */
export function formText(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}
