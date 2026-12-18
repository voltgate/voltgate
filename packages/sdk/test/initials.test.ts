import { describe, expect, it } from "vitest";
import { AVATAR_TONES, avatarTone, initialsOf } from "../src/internal/initials.js";

describe("initialsOf", () => {
  it("nimmt die ersten Buchstaben der ersten beiden Wörter", () => {
    expect(initialsOf("Mara Keller")).toBe("MK");
    expect(initialsOf("  jonas   von keller ")).toBe("JV");
  });

  it("ein Wort: die ersten zwei Zeichen", () => {
    expect(initialsOf("admin")).toBe("AD");
    expect(initialsOf("X")).toBe("X");
    expect(initialsOf("")).toBe("");
  });

  it("Umlaute und Zeichen außerhalb der BMP", () => {
    expect(initialsOf("Ömer Ünal")).toBe("ÖÜ");
    expect(initialsOf("ärger")).toBe("ÄR");
    expect(initialsOf("😀 Smile")).toBe("😀S");
  });
});

describe("avatarTone", () => {
  it("stabil über die ID", () => {
    expect(avatarTone(1)).toBe("consumer");
    expect(avatarTone(6)).toBe("primary");
    expect(avatarTone(7)).toBe(avatarTone(1));
    for (let id = 1; id < 20; id++) expect(AVATAR_TONES).toContain(avatarTone(id));
  });
});
