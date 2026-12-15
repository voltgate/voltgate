// minisign mit node:crypto (BLAKE2b-512, Ed25519)
import { createHash, createPublicKey, verify } from "node:crypto";
import { type MinisignCrypto, verifyMinisign } from "../minisign.js";

/** DER-Präfix eines Ed25519-Public-Keys im SPKI-Format (RFC 8410) */
const ED25519_SPKI_PREFIX = Uint8Array.from([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
]);

export const nodeMinisignCrypto: MinisignCrypto = {
  blake2b512: (data) => createHash("blake2b512").update(data).digest(),
  verifyEd25519: (publicKey, message, signature) => {
    const der = new Uint8Array([...ED25519_SPKI_PREFIX, ...publicKey]);
    const key = createPublicKey({ key: Buffer.from(der), format: "der", type: "spki" });
    return verify(null, message, key, signature);
  },
};

/** Prüft eine minisign-Signatur mit `node:crypto`; liefert den trusted comment */
export function verifyMinisignNode(
  data: Uint8Array,
  signatureText: string,
  publicKeyText: string,
): string {
  return verifyMinisign(data, signatureText, publicKeyText, nodeMinisignCrypto);
}
