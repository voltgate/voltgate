// Lage der Beschriftungen in der Kurve des geplanten Ladestands (rein): Jede Beschriftung bekommt die
// erste Lage neben ihrem Punkt, die in der Fläche liegt, keine andere überdeckt und die Kurve möglichst
// wenig kreuzt. Gerechnet wird in Prozent der Fläche mit den Maßen der schmalsten Darstellung (288 px
// breit, 150 px hoch); breiter oder höher rücken die Texte nur weiter auseinander.

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Lage des Textes zum Punkt: waagrecht beginnend, mittig oder endend, darüber oder darunter */
export interface Placement {
  align: "start" | "center" | "end";
  side: "above" | "below";
}

export interface Anchor {
  /** Lage in Prozent, von links bzw. von oben */
  x: number;
  y: number;
}

const MIN_WIDTH = 288;
const MIN_HEIGHT = 150;

/** Abstand des Textes vom Punkt in px, waagrecht und senkrecht (auch im Stil von `outlook-plan.ts`) */
export const LABEL_GAP = { x: 8, y: 7 };

/** Platz über der 100-%-Linie für Beschriftungen in px (`--voltgate-space-4` im Stil der Kurve) */
export const HEADROOM = 16;

/** Breite je Zeichen und Zeilenhöhe in px: Werte an den Punkten bzw. kleine Texte */
export const VALUE_FONT = { char: 9.5, line: 18 };
export const SMALL_FONT = { char: 7, line: 15 };
type Font = typeof VALUE_FONT;

const percentX = (px: number) => (px / MIN_WIDTH) * 100;
const percentY = (px: number) => (px / MIN_HEIGHT) * 100;

/** Breite eines kleinen Textes in Prozent der schmalsten Fläche */
export const smallWidth = (text: string) => percentX(text.length * SMALL_FONT.char);

const SIDES = ["above", "below"] as const;

/** Reihenfolge der Versuche: mittig, rechts, links, je darüber und darunter */
export const AROUND: Placement[] = (["center", "start", "end"] as const).flatMap((align) =>
  SIDES.map((side) => ({ align, side })),
);

/** Fläche des Textes in dieser Lage */
export function boxOf(anchor: Anchor, place: Placement, text: string, font: Font): Box {
  const width = percentX(text.length * font.char);
  const gapX = percentX(LABEL_GAP.x);
  const left = {
    start: anchor.x + gapX,
    center: anchor.x - width / 2,
    end: anchor.x - gapX - width,
  }[place.align];
  const height = percentY(font.line);
  const gapY = percentY(LABEL_GAP.y);
  const top = place.side === "above" ? anchor.y - gapY - height : anchor.y + gapY;
  return { left, right: left + width, top, bottom: top + height };
}

export const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const inside = ({ left, right, top, bottom }: Box) =>
  left >= 0 && right <= 100 && top >= -percentY(HEADROOM) && bottom <= 100;

const contains = (box: Box, { x, y }: Anchor) =>
  x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

/** Mögliche Lage: Anker und Seite, mit der belegten Fläche */
export interface Spot extends Placement {
  anchor: Anchor;
  box: Box;
}

/** Beste freie Lage unter den Ankern und Seiten; `null`, wenn keine frei ist */
export function placeLabel(
  text: string,
  options: { anchors: Anchor[]; places: Placement[]; font: Font },
  taken: readonly Box[],
  curve: readonly Anchor[],
): Spot | null {
  const spots = options.anchors.flatMap((anchor) =>
    options.places.map((place) => ({
      ...{ ...place, anchor, box: boxOf(anchor, place, text, options.font) },
    })),
  );
  const free = spots.filter(
    ({ box }) => inside(box) && !taken.some((other) => overlaps(box, other)),
  );
  const crossings = ({ box }: Spot) => curve.filter((point) => contains(box, point)).length;
  let best: Spot | null = null;
  for (const spot of free) if (!best || crossings(spot) < crossings(best)) best = spot;
  return best;
}
