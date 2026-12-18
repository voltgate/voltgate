import { describe, expect, it } from "vitest";
import {
  clampZoom,
  moveBy,
  offsetOf,
  pointAt,
  project,
  tilesFor,
  tileUrlOf,
  unproject,
} from "../src/pages/house/map-math.js";

const FREIBURG = { lat: 47.98731, lon: 7.88294 };
const SIZE = { width: 600, height: 230 };

describe("map-math", () => {
  it("project und unproject sind invers", () => {
    const p = project(FREIBURG.lat, FREIBURG.lon, 16);
    const back = unproject(p.x, p.y, 16);
    expect(back.lat).toBeCloseTo(FREIBURG.lat, 6);
    expect(back.lon).toBeCloseTo(FREIBURG.lon, 6);
    expect(project(0, 0, 0)).toEqual({ x: 128, y: 128 });
  });

  it("Kachel von Freiburg bei Zoom 16 wie bei OSM", () => {
    const tiles = tilesFor(FREIBURG, 16, 1, 1);
    expect(tiles).toEqual([expect.objectContaining({ z: 16, x: 34203, y: 22784 })]);
  });

  it("Kacheln decken den Ausschnitt ab, x läuft um die Erde, y bleibt in der Welt", () => {
    const tiles = tilesFor(FREIBURG, 16, SIZE.width, SIZE.height);
    expect(Math.min(...tiles.map((t) => t.left))).toBeLessThanOrEqual(0);
    expect(Math.max(...tiles.map((t) => t.left + 256))).toBeGreaterThanOrEqual(SIZE.width);
    const edge = tilesFor({ lat: 0, lon: 179.99 }, 3, 600, 230);
    expect(edge.map((t) => t.x)).toContain(0);
    const pole = tilesFor({ lat: 85, lon: 0 }, 3, 600, 600);
    expect(pole.every((t) => t.y >= 0)).toBe(true);
  });

  it("URL aus der Vorlage", () => {
    expect(tileUrlOf("https://t.test/{z}/{x}/{y}.png", 5, 16, 11)).toBe(
      "https://t.test/5/16/11.png",
    );
  });

  it("Zoom 3–18, ganzzahlig", () => {
    expect([clampZoom(1), clampZoom(10.4), clampZoom(25)]).toEqual([3, 10, 18]);
  });

  it("Ziehen nach rechts verschiebt die Mitte nach Westen", () => {
    const moved = moveBy(FREIBURG, 100, 0, 16);
    expect(moved.lon).toBeLessThan(FREIBURG.lon);
    expect(moved.lat).toBeCloseTo(FREIBURG.lat, 6);
  });

  it("offsetOf und pointAt passen zusammen; die Mitte liegt in der Mitte", () => {
    expect(offsetOf(FREIBURG, FREIBURG, 16, SIZE)).toEqual({ x: 300, y: 115 });
    const at = pointAt({ x: 410, y: 20 }, FREIBURG, 16, SIZE);
    const back = offsetOf(at, FREIBURG, 16, SIZE);
    expect(back.x).toBeCloseTo(410, 6);
    expect(back.y).toBeCloseTo(20, 6);
  });
});
