// Web-Mercator für die Karte „Standort“: Koordinaten ↔ Pixel, sichtbare Kacheln, Zoom und Verschieben
export const TILE_SIZE = 256;
export const MIN_ZOOM = 3;
export const MAX_ZOOM = 18;
/** Grenze der Projektion (Web-Mercator ist bei ±85,05° quadratisch) */
const MAX_LAT = 85.05112878;

export interface LatLon {
  lat: number;
  lon: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Tile {
  z: number;
  /** Index der Kachel (x umlaufend um die Erde) */
  x: number;
  y: number;
  /** Lage im Ausschnitt in Pixeln */
  left: number;
  top: number;
}

const worldSize = (zoom: number) => TILE_SIZE * 2 ** zoom;

/** Koordinaten → Pixel der Welt bei `zoom` */
export function project(lat: number, lon: number, zoom: number): Point {
  const size = worldSize(zoom);
  const sin = Math.sin((clampLat(lat) * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

/** Pixel der Welt → Koordinaten; Länge auf −180…180 gefaltet */
export function unproject(x: number, y: number, zoom: number): LatLon {
  const size = worldSize(zoom);
  const n = Math.PI - (2 * Math.PI * y) / size;
  const lat = (180 / Math.PI) * Math.atan(Math.sinh(n));
  return { lat: clampLat(lat), lon: wrapLon((x / size) * 360 - 180) };
}

/** Kacheln für einen Ausschnitt `width`×`height` mit `center` in der Mitte */
export function tilesFor(center: LatLon, zoom: number, width: number, height: number): Tile[] {
  const z = Math.round(zoom);
  const count = 2 ** z;
  const mid = project(center.lat, center.lon, z);
  const origin = { x: mid.x - width / 2, y: mid.y - height / 2 };
  const tiles: Tile[] = [];
  for (let ty = Math.floor(origin.y / TILE_SIZE); ty * TILE_SIZE < origin.y + height; ty++) {
    if (ty < 0 || ty >= count) continue;
    for (let tx = Math.floor(origin.x / TILE_SIZE); tx * TILE_SIZE < origin.x + width; tx++) {
      const x = ((tx % count) + count) % count;
      const left = tx * TILE_SIZE - origin.x;
      tiles.push({ z, x, y: ty, left, top: ty * TILE_SIZE - origin.y });
    }
  }
  return tiles;
}

/** URL einer Kachel aus der Vorlage mit `{z}`, `{x}` und `{y}` */
export function tileUrlOf(template: string, z: number, x: number, y: number): string {
  return template
    .replaceAll("{z}", String(z))
    .replaceAll("{x}", String(x))
    .replaceAll("{y}", String(y));
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom)));
}

/** Mitte nach Ziehen um `dx`/`dy` Pixel (Inhalt nach rechts = Mitte nach Westen) */
export function moveBy(center: LatLon, dx: number, dy: number, zoom: number): LatLon {
  const mid = project(center.lat, center.lon, zoom);
  return unproject(mid.x - dx, mid.y - dy, zoom);
}

/** Lage von `point` im Ausschnitt `width`×`height` um `center` */
export function offsetOf(
  point: LatLon,
  center: LatLon,
  zoom: number,
  size: { width: number; height: number },
): Point {
  const p = project(point.lat, point.lon, zoom);
  const mid = project(center.lat, center.lon, zoom);
  return { x: p.x - mid.x + size.width / 2, y: p.y - mid.y + size.height / 2 };
}

/** Koordinaten des Pixels `at` im Ausschnitt `width`×`height` um `center` */
export function pointAt(
  at: Point,
  center: LatLon,
  zoom: number,
  size: { width: number; height: number },
): LatLon {
  return moveBy(center, size.width / 2 - at.x, size.height / 2 - at.y, zoom);
}

function clampLat(lat: number): number {
  return Math.min(MAX_LAT, Math.max(-MAX_LAT, lat));
}

function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}
