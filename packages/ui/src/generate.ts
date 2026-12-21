// Zufällige Werte für String-Felder mit `generate` (z. B. ntfy-Themen): übersetztes Präfix plus Code
// aus a–z und 0–9, gleichverteilt über `crypto.getRandomValues`
import type { GenerateOption, SettingsSchema } from "@voltgate/sdk/schema";
import type { FormValue, Translate } from "./form-controls.js";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
/** Größtes Vielfaches der Alphabetlänge unter 256; Bytes darüber verworfen (keine Schieflage) */
const LIMIT = 256 - (256 % ALPHABET.length);

export type RandomBytes = (count: number) => Uint8Array;

const cryptoBytes: RandomBytes = (count) => crypto.getRandomValues(new Uint8Array(count));

/** Code aus `length` Zeichen a–z, 0–9 */
export function randomCode(length: number, bytes: RandomBytes = cryptoBytes): string {
  let code = "";
  while (code.length < length) {
    for (const byte of bytes(length)) {
      if (byte < LIMIT && code.length < length) code += ALPHABET[byte % ALPHABET.length];
    }
  }
  return code;
}

/** Wert eines Felds mit `generate`, z. B. `voltgate-haus-k3x9q2mfa7` */
export function generatedValue(option: GenerateOption, t: Translate, bytes?: RandomBytes): string {
  const prefix = option.prefix ? t(option.prefix) : "";
  return `${prefix}${randomCode(option.length, bytes)}`;
}

/** Leere Felder mit `generate` bekommen einen zufälligen Wert, gesetzte bleiben */
export function withGenerated(
  schema: SettingsSchema,
  values: Record<string, FormValue>,
  t: Translate,
): Record<string, FormValue> {
  const result = { ...values };
  for (const field of schema.fields) {
    if (field.type !== "string" || !field.generate) continue;
    const value = result[field.key];
    if (value === undefined || value === null || value === "")
      result[field.key] = generatedValue(field.generate, t);
  }
  return result;
}
