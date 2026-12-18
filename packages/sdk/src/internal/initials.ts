// Avatar eines Benutzers: Initialen aus dem Namen und eine feste Farbe aus der ID (Shell, Übersicht)

/** Farb-Tokens der Avatare in fester Reihenfolge */
export const AVATAR_TONES = ["primary", "consumer", "battery", "pv", "grid", "home"] as const;

/** Erste Buchstaben der ersten beiden Wörter, sonst die ersten zwei Zeichen, in Großbuchstaben */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length >= 2 ? [first(words[0]), first(words[1])] : Array.from(words[0] ?? "").slice(0, 2);
  return letters.join("").toLocaleUpperCase("de");
}

/** Farbe eines Benutzers, stabil über seine ID */
export function avatarTone(id: number): (typeof AVATAR_TONES)[number] {
  const index =
    ((Math.trunc(id) % AVATAR_TONES.length) + AVATAR_TONES.length) % AVATAR_TONES.length;
  return AVATAR_TONES[index];
}

function first(word: string): string {
  return Array.from(word)[0] ?? "";
}
