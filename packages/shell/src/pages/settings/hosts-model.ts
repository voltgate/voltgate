// Eigene Domain aus der Eingabe: auch eine kopierte Adresse mit Schema, Port und Pfad ergibt den Namen
import { HOST_NAME_MAX, HOST_NAME_PATTERN } from "@voltgate/sdk/schema";

const NAME = new RegExp(HOST_NAME_PATTERN);

/** Hostname in Kleinbuchstaben (Umlaute wie im Host-Header als Punycode), sonst `null` */
export function hostFromInput(input: string): string | null {
  const text = input.trim();
  const web = /^https?:\/\//i.test(text);
  if (!web && text.includes("://")) return null;
  try {
    const { hostname } = new URL(web ? text : `http://${text}`);
    const name = hostname.replace(/\.$/, "");
    return NAME.test(name) && name.length <= HOST_NAME_MAX ? name : null;
  } catch {
    return null;
  }
}
