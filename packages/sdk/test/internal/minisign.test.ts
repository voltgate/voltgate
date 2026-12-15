// Verifier gegen Signaturen, die das echte minisign-Tool erzeugt hat (packaging/test/fixtures)
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { keyIdHex, MinisignError, parseMinisignPublicKey } from "../../src/internal/minisign.js";
import { verifyMinisignNode } from "../../src/internal/node/minisign.js";

const FIXTURES = resolve(import.meta.dirname, "../../../../packaging/test/fixtures");
const read = (name: string) => readFileSync(resolve(FIXTURES, name));
const text = (name: string) => read(name).toString("utf8");

const data = read("signed.json");
const signature = text("signed.json.minisig");
const publicKey = text("test-release.pub");

describe("minisign", () => {
  it("prüft eine gültige ED-Signatur und liefert den trusted comment", () => {
    expect(verifyMinisignNode(data, signature, publicKey)).toBe("voltgate test release");
  });

  it("akzeptiert den Public Key auch als Base64-Zeile", () => {
    const base64 = publicKey.split("\n")[1];
    expect(verifyMinisignNode(data, signature, base64)).toBe("voltgate test release");
    expect(keyIdHex(parseMinisignPublicKey(base64).keyId)).toBe("CFC8CE50829C9CDA");
  });

  it("lehnt eine manipulierte Datei ab", () => {
    const changed = Buffer.from(data.toString("utf8").replace("0.1.0", "0.1.1"));
    expect(() => verifyMinisignNode(changed, signature, publicKey)).toThrow(
      "Signatur passt nicht zur Datei",
    );
  });

  it("lehnt einen anderen Schlüssel über die Key-ID ab", () => {
    expect(() => verifyMinisignNode(data, signature, text("other.pub"))).toThrow(
      /Signatur stammt von Schlüssel CFC8CE50829C9CDA, erwartet/,
    );
  });

  it("lehnt einen geänderten trusted comment ab", () => {
    const forged = signature.replace("voltgate test release", "voltgate test release 2");
    expect(() => verifyMinisignNode(data, forged, publicKey)).toThrow(
      "Signatur des trusted comment ist ungültig",
    );
  });

  it("lehnt das Legacy-Format Ed ab", () => {
    expect(() => verifyMinisignNode(data, text("signed.json.legacy.minisig"), publicKey)).toThrow(
      "Signaturformat Ed wird nicht unterstützt (nur ED)",
    );
  });

  it("lehnt kaputte Dateien mit MinisignError ab", () => {
    expect(() => verifyMinisignNode(data, "kein minisign", publicKey)).toThrow(MinisignError);
    expect(() => verifyMinisignNode(data, signature, "RWT!!")).toThrow(MinisignError);
  });
});
