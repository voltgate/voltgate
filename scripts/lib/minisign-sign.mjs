// Signiert im minisign-Format `ED` mit einem Schlüssel ohne Passwort (`minisign -G -E -W`), z. B. dem
// Test-Schlüssel unter packaging/test/fixtures. Für Schlüssel mit Passwort bleibt das echte minisign-Tool.
import { createHash, createPrivateKey, sign } from "node:crypto";

/** DER-Präfix eines Ed25519-Private-Keys (PKCS#8 mit 32-Byte-Seed, RFC 8410) */
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SECRET_KEY_BYTES = 158;

/**
 * Secret-Key-Datei: "Ed", KDF ("\0\0" = ohne Passwort), "B2", Salt, Limits, dann Key-ID (8),
 * Secret Key (Seed 32 + Public Key 32) und Prüfsumme (32)
 * @param {string} text
 */
export function parseUnencryptedSecretKey(text) {
  const line = text.split(/\r?\n/).find((l) => l.trim() !== "" && !l.startsWith("untrusted"));
  const raw = Buffer.from(line ?? "", "base64");
  if (raw.length !== SECRET_KEY_BYTES || raw.subarray(0, 2).toString() !== "Ed") {
    throw new Error("Kein minisign-Ed25519-Secret-Key");
  }
  if (raw[2] !== 0 || raw[3] !== 0) {
    throw new Error("Secret Key ist mit Passwort geschützt; bitte das minisign-Tool verwenden");
  }
  const keyId = raw.subarray(54, 62);
  const seed = raw.subarray(62, 94);
  const key = createPrivateKey({
    key: Buffer.concat([PKCS8_PREFIX, seed]),
    format: "der",
    type: "pkcs8",
  });
  return { keyId, key };
}

/**
 * Inhalt der .minisig-Datei für `data`
 * @param {Uint8Array} data
 * @param {string} secretKeyText
 * @param {string} trustedComment
 */
export function signMinisign(data, secretKeyText, trustedComment) {
  const { keyId, key } = parseUnencryptedSecretKey(secretKeyText);
  const digest = createHash("blake2b512").update(data).digest();
  const signature = sign(null, digest, key);
  const globalSignature = sign(null, Buffer.concat([signature, Buffer.from(trustedComment)]), key);
  const sigLine = Buffer.concat([Buffer.from("ED"), keyId, signature]).toString("base64");
  return [
    "untrusted comment: signature from minisign secret key",
    sigLine,
    `trusted comment: ${trustedComment}`,
    globalSignature.toString("base64"),
    "",
  ].join("\n");
}
