import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/auth/password.js";

describe("scrypt-Passwörter", () => {
  it("prüft das richtige Passwort und lehnt ein falsches ab", async () => {
    const hash = await hashPassword("geheim123");
    expect(hash).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(await verifyPassword("geheim123", hash)).toBe(true);
    expect(await verifyPassword("geheim124", hash)).toBe(false);
  });

  it("erzeugt pro Aufruf ein anderes Salt", async () => {
    expect(await hashPassword("x")).not.toBe(await hashPassword("x"));
  });

  it("lehnt fremde Formate ab", async () => {
    expect(await verifyPassword("x", "plain")).toBe(false);
    expect(await verifyPassword("x", "bcrypt$1$2$3$4$5")).toBe(false);
  });
});
