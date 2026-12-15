// Typen für minisign-sign.mjs (Tests in TypeScript importieren den Signierer)
import type { KeyObject } from "node:crypto";

export function parseUnencryptedSecretKey(text: string): { keyId: Buffer; key: KeyObject };
export function signMinisign(
  data: Uint8Array,
  secretKeyText: string,
  trustedComment: string,
): string;
