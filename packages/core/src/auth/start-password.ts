// Startpasswort für neue Benutzer und nach dem Zurücksetzen: drei Wörter und vier Ziffern
// (24 Bit aus den Wörtern, gut 13 Bit aus den Ziffern); die Sperre nach Fehlversuchen begrenzt
// das Raten, und die Sitzung bleibt nur lesend, bis der Benutzer ein eigenes Passwort setzt
import { randomInt } from "node:crypto";

/** 256 kurze deutsche Wörter ohne Umlaute, jedes genau einmal */
// prettier-ignore
export const WORDS: readonly string[] = [
  "abend", "acker", "adler", "affe", "ahorn", "akte", "alge", "alpen", "ampel", "anker", "apfel",
  "arche", "arena", "asche", "ast", "atlas", "bach", "bahn", "ball", "band", "bank", "bart", "bau",
  "baum", "beere", "berg", "besen", "biene", "birke", "birne", "blatt", "blitz", "blume", "boden",
  "bogen", "boje", "boot", "brett", "brief", "brot", "buch", "bucht", "burg", "busch", "butter",
  "dach", "dachs", "damm", "daumen", "decke", "deich", "delta", "distel", "dorf", "draht",
  "drache", "duft", "dune", "eber", "efeu", "eiche", "eimer", "eis", "elch", "elster", "engel",
  "ente", "erbse", "erde", "esche", "esel", "eule", "fackel", "faden", "falke", "farn", "feder",
  "fels", "fenster", "ferse", "fest", "feuer", "fichte", "filz", "fink", "fisch", "flagge", "floh",
  "flosse", "flur", "fluss", "fohlen", "frosch", "fuchs", "funke", "gabel", "gans", "garten",
  "geige", "gipfel", "glas", "glocke", "gold", "gras", "grotte", "gurke", "hafen", "hafer",
  "hagel", "hahn", "hai", "hammer", "hand", "hase", "hecht", "hecke", "hefe", "heide", "heu",
  "himmel", "hirsch", "hof", "honig", "horn", "hummel", "hut", "igel", "insel", "jacke", "kabel",
  "kahn", "kamel", "kamm", "kanne", "kante", "karte", "kater", "kerze", "kette", "kiefer", "kiste",
  "klee", "knopf", "koffer", "kohl", "komet", "korb", "kran", "krone", "kugel", "kuh", "kurve",
  "lachs", "lager", "lampe", "land", "laub", "lerche", "licht", "linde", "lotse", "luchs",
  "mantel", "marder", "mauer", "meise", "melone", "milch", "minze", "mond", "moos", "motte",
  "mohn", "mulde", "nadel", "nagel", "nebel", "nest", "netz", "nuss", "oase", "ofen", "orgel",
  "otter", "palme", "panda", "pappel", "pfad", "pferd", "pilz", "pinsel", "quelle", "rabe", "rad",
  "rahmen", "regen", "reh", "reiher", "rinde", "ring", "robbe", "rose", "rubin", "ruder", "saat",
  "sack", "sand", "schaf", "schal", "schiff", "schnee", "segel", "seil", "senf", "sichel", "sonne",
  "spatz", "stern", "stock", "storch", "strand", "stroh", "tanne", "tasse", "teich", "teller",
  "tiger", "tisch", "tor", "traube", "tulpe", "turm", "ufer", "uhr", "ulme", "vase", "vogel",
  "wabe", "wagen", "wal", "wald", "wanne", "weide", "weizen", "welle", "wiese", "wind", "wolke",
  "wolle", "zange", "zapfen", "zebra", "zeder", "ziege", "zimt", "zwerg",
];

/** Zufallszahl in [min, max); Standard `crypto.randomInt` */
export type RandomInt = (min: number, max: number) => number;

/** z. B. `tulpe-anker-wald-7193` */
export function startPassword(random: RandomInt = randomInt): string {
  const words = [0, 1, 2].map(() => WORDS[random(0, WORDS.length)]);
  const digits = String(random(0, 10_000)).padStart(4, "0");
  return [...words, digits].join("-");
}
