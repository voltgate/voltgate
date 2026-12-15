// Verschlüsselung von Secrets (AES-256-GCM); Schlüssel `<dataDir>/secret.key` (32 Byte, 0600)
import { errorMessage } from "@voltgate/sdk/internal";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const PREFIX = "enc:v1:";
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export class SecretBox {
  private key: Buffer | null = null;

  /** Der Schlüssel wird erst bei der ersten Verwendung gelesen bzw. erzeugt */
  constructor(private readonly keyPath: string) {}

  static isSealed(value: unknown): value is string {
    return typeof value === "string" && value.startsWith(PREFIX);
  }

  seal(plain: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.loadKey(), iv);
    const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
  }

  /** Wirft bei manipulierten Daten oder einem anderen Schlüssel */
  open(sealed: string): string {
    const raw = Buffer.from(sealed.slice(PREFIX.length), "base64url");
    const decipher = createDecipheriv("aes-256-gcm", this.loadKey(), raw.subarray(0, IV_BYTES));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const data = raw.subarray(IV_BYTES + TAG_BYTES);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  }

  private loadKey(): Buffer {
    this.key ??= readOrCreateKey(this.keyPath);
    return this.key;
  }
}

/** `wx`: Ein paralleler Start erzeugt keinen zweiten Schlüssel */
function readOrCreateKey(path: string): Buffer {
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, randomBytes(KEY_BYTES), { flag: "wx", mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
      throw new Error(`Secret key ${path} not created: ${errorMessage(err)}`, { cause: err });
    }
  }
  const key = readFileSync(path);
  if (key.length !== KEY_BYTES) throw new Error(`Secret key ${path} must have ${KEY_BYTES} bytes`);
  return key;
}
