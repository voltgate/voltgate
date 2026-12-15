// Verifier für minisign-Signaturen im Format `ED` (Ed25519 über BLAKE2b-512 der Datei).
// Ohne Node und DOM: die Kryptografie (BLAKE2b-512, Ed25519) kommt von außen (`internal/node.ts`).
// Format: https://jedisct1.github.io/minisign/ (Public Key: "Ed" ‖ Key-ID ‖ Key,
// Signatur: "ED" ‖ Key-ID ‖ Sig, danach trusted comment und globale Signatur über Sig ‖ Kommentar)

export interface MinisignCrypto {
  blake2b512(data: Uint8Array): Uint8Array;
  /** Ed25519 mit dem rohen 32-Byte-Public-Key */
  verifyEd25519(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean;
}

export interface MinisignPublicKey {
  keyId: Uint8Array;
  key: Uint8Array;
}

export interface MinisignSignature {
  algorithm: string;
  keyId: Uint8Array;
  signature: Uint8Array;
  trustedComment: string;
  globalSignature: Uint8Array;
}

export class MinisignError extends Error {
  override name = "MinisignError";
}

const KEY_BYTES = 42;
const SIG_BYTES = 74;
const GLOBAL_SIG_BYTES = 64;
const TRUSTED_PREFIX = "trusted comment: ";

/** Public Key als Base64 oder als Datei mit `untrusted comment:`-Zeile */
export function parseMinisignPublicKey(text: string): MinisignPublicKey {
  const lines = contentLines(text).filter((line) => !line.startsWith("untrusted comment:"));
  const raw = decodeBase64(lines[0] ?? "", "Public Key");
  if (raw.length !== KEY_BYTES || ascii(raw.subarray(0, 2)) !== "Ed") {
    throw new MinisignError("Public Key ist kein minisign-Ed25519-Schlüssel");
  }
  return { keyId: raw.slice(2, 10), key: raw.slice(10) };
}

/** Signaturdatei: untrusted comment, Signatur, trusted comment, globale Signatur */
export function parseMinisignSignature(text: string): MinisignSignature {
  const [untrusted, sigLine, trusted, globalLine] = contentLines(text);
  if (!untrusted?.startsWith("untrusted comment:") || !trusted?.startsWith(TRUSTED_PREFIX)) {
    throw new MinisignError("Signaturdatei hat nicht das minisign-Format");
  }
  const raw = decodeBase64(sigLine ?? "", "Signatur");
  const globalSignature = decodeBase64(globalLine ?? "", "globale Signatur");
  if (raw.length !== SIG_BYTES || globalSignature.length !== GLOBAL_SIG_BYTES) {
    throw new MinisignError("Signatur hat eine falsche Länge");
  }
  return {
    algorithm: ascii(raw.subarray(0, 2)),
    keyId: raw.slice(2, 10),
    signature: raw.slice(10),
    trustedComment: trusted.slice(TRUSTED_PREFIX.length),
    globalSignature,
  };
}

/**
 * Prüft `data` gegen die Signaturdatei und den Public Key; liefert den trusted comment.
 * Das Legacy-Format `Ed` (ohne Prehash) wird abgelehnt.
 */
export function verifyMinisign(
  data: Uint8Array,
  signatureText: string,
  publicKeyText: string,
  crypto: MinisignCrypto,
): string {
  const key = parseMinisignPublicKey(publicKeyText);
  const sig = parseMinisignSignature(signatureText);
  if (sig.algorithm !== "ED") {
    throw new MinisignError(`Signaturformat ${sig.algorithm} wird nicht unterstützt (nur ED)`);
  }
  if (!sameBytes(sig.keyId, key.keyId)) {
    throw new MinisignError(
      `Signatur stammt von Schlüssel ${keyIdHex(sig.keyId)}, erwartet ${keyIdHex(key.keyId)}`,
    );
  }
  checkSignatures(data, sig, key, crypto);
  return sig.trustedComment;
}

function checkSignatures(
  data: Uint8Array,
  sig: MinisignSignature,
  key: MinisignPublicKey,
  crypto: MinisignCrypto,
): void {
  if (!crypto.verifyEd25519(key.key, crypto.blake2b512(data), sig.signature)) {
    throw new MinisignError("Signatur passt nicht zur Datei");
  }
  const comment = new TextEncoder().encode(sig.trustedComment);
  const signed = new Uint8Array([...sig.signature, ...comment]);
  if (!crypto.verifyEd25519(key.key, signed, sig.globalSignature)) {
    throw new MinisignError("Signatur des trusted comment ist ungültig");
  }
}

/** Key-ID wie minisign sie anzeigt (64-Bit-Zahl, little-endian gespeichert) */
export function keyIdHex(keyId: Uint8Array): string {
  return [...keyId]
    .reverse()
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
}

function contentLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function decodeBase64(text: string, what: string): Uint8Array {
  try {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  } catch (err) {
    throw new MinisignError(`${what} ist kein gültiges Base64`, { cause: err });
  }
}

function ascii(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
