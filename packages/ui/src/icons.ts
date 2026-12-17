// Strich-Icons im 24er-Raster aus dem Designentwurf A „Klar“ (docs/storybooks/src/common.py, ICON_PATHS).
// Die Formen liegen als Daten vor, damit `voltgate-icon` sie per `svg`-Template ohne `unsafeHTML` zeichnet.

/** Eine Form: Pfad, Kreis `[cx, cy, r]` oder Rechteck `[x, y, width, height, rx?]` */
export type IconShape =
  | { path: string }
  | { circle: readonly [number, number, number] }
  | {
      rect:
        | readonly [number, number, number, number]
        | readonly [number, number, number, number, number];
    };

export const ICONS = {
  home: [{ path: "M3 10.5 12 3l9 7.5" }, { path: "M5 9.5V21h14V9.5" }, { path: "M10 21v-6h4v6" }],
  bolt: [{ path: "M13 2 3 14h9l-1 8 10-12h-9z" }],
  sun: [
    { circle: [12, 12, 4] },
    {
      path: "M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
    },
  ],
  battery: [{ rect: [2, 7, 17, 10, 2] }, { path: "M22 11v2M6 10v4M10 10v4" }],
  grid: [{ path: "M9 22 12 3l3 19M6 7h12M7.5 12h9M8.5 17h7" }],
  plug: [{ path: "M9 2v6M15 2v6" }, { path: "M6 8h12v4a6 6 0 0 1-12 0z" }, { path: "M12 18v4" }],
  car: [
    { path: "M4 16v-4l2-5h12l2 5v4z" },
    { path: "M4 12h16" },
    { circle: [7.5, 16.5, 1.5] },
    { circle: [16.5, 16.5, 1.5] },
  ],
  chart: [{ path: "M3 3v18h18" }, { path: "M7 15l4-4 3 3 5-6" }],
  addons: [
    { rect: [3, 3, 7, 7, 1.5] },
    { rect: [14, 3, 7, 7, 1.5] },
    { rect: [3, 14, 7, 7, 1.5] },
    { path: "M17.5 14v7M14 17.5h7" },
  ],
  users: [
    { circle: [9, 8, 3.5] },
    { path: "M2.5 20a6.5 6.5 0 0 1 13 0" },
    { path: "M16 4.5a3.5 3.5 0 0 1 0 7M18 14.2a6.5 6.5 0 0 1 3.5 5.8" },
  ],
  user: [{ circle: [12, 8, 4] }, { path: "M4 21a8 8 0 0 1 16 0" }],
  sliders: [
    { path: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" },
    { circle: [16, 6, 2] },
    { circle: [10, 12, 2] },
    { circle: [18, 18, 2] },
  ],
  pin: [{ path: "M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" }, { circle: [12, 10, 2.5] }],
  clock: [{ circle: [12, 12, 9] }, { path: "M12 7v5l3 2" }],
  layers: [
    { path: "M12 3 2 8l10 5 10-5z" },
    { path: "M2 12.5l10 5 10-5" },
    { path: "M2 17l10 5 10-5" },
  ],
  door: [
    { path: "M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17" },
    { path: "M3 21h18" },
    { circle: [15, 12, 1] },
  ],
  thermo: [{ path: "M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z" }],
  washer: [
    { rect: [4, 2.5, 16, 19, 2] },
    { circle: [12, 13, 4.5] },
    { path: "M7.5 6h.01M10.5 6h.01" },
  ],
  dish: [{ rect: [4, 2.5, 16, 19, 2] }, { path: "M4 7h16M8 12h8M8 15.5h8" }],
  lamp: [{ path: "M8 2h8l3 8H5z" }, { path: "M12 10v9M8 22h8" }],
  snow: [{ path: "M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7" }],
  drop: [{ path: "M12 2.7s7 7.3 7 12.3a7 7 0 0 1-14 0c0-5 7-12.3 7-12.3z" }],
  flame: [
    {
      path: "M12 22a7 7 0 0 0 7-7c0-4-3-6-4-9-1 2-2 3-3 3 0-2-1-4-3-6 0 4-4 7-4 12a7 7 0 0 0 7 7z",
    },
  ],
  monitor: [{ rect: [2, 3, 20, 14, 2] }, { path: "M8 21h8M12 17v4" }],
  radiator: [{ path: "M6 3v18M18 3v18M6 7h12M6 11h12M6 15h12M6 19h12" }],
  fan: [
    { circle: [12, 12, 1.5] },
    {
      path: "M12 10.5C12 6 13 3 16 3s3 4-1.5 7.5M13.5 12c4.5 0 7.5 1 7.5 4s-4 3-7.5-1.5M12 13.5c0 4.5-1 7.5-4 7.5s-3-4 1.5-7.5M10.5 12C6 12 3 11 3 8s4-3 7.5 1.5",
    },
  ],
  gauge: [{ path: "M3.5 17a9 9 0 1 1 17 0" }, { path: "M12 13l4-5" }, { circle: [12, 13, 1.2] }],
  tag: [{ path: "M3 12V3h9l9 9-9 9z" }, { circle: [7.5, 7.5, 1.5] }],
  cloud: [{ path: "M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 18z" }],
  cloudsun: [
    { path: "M8 6.5V5M3.5 11H2M4.8 7.8l-1-1M11.2 7.8l1-1" },
    { path: "M5 11a3 3 0 0 1 5.6-1.5" },
    { path: "M9 20h8a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.3A2.9 2.9 0 0 0 9 20z" },
  ],
  shield: [{ path: "M12 2.5 4 5.5v6c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10v-6z" }],
  check: [{ path: "M4 12.5l5 5L20 6.5" }],
  plus: [{ path: "M12 5v14M5 12h14" }],
  minus: [{ path: "M5 12h14" }],
  search: [{ circle: [11, 11, 7] }, { path: "M20 20l-4-4" }],
  "chev-r": [{ path: "M9 5l7 7-7 7" }],
  "chev-l": [{ path: "M15 5l-7 7 7 7" }],
  "chev-d": [{ path: "M5 9l7 7 7-7" }],
  "chev-u": [{ path: "M5 15l7-7 7 7" }],
  "arrow-r": [{ path: "M4 12h16M14 6l6 6-6 6" }],
  "arrow-u": [{ path: "M12 19V5M6 11l6-6 6 6" }],
  "arrow-d": [{ path: "M12 5v14M6 13l6 6 6-6" }],
  lock: [{ rect: [4, 11, 16, 10, 2] }, { path: "M8 11V7a4 4 0 0 1 8 0v4" }],
  unlock: [{ rect: [4, 11, 16, 10, 2] }, { path: "M8 11V7a4 4 0 0 1 7.7-1.5" }],
  eye: [{ path: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" }, { circle: [12, 12, 3] }],
  key: [{ circle: [7.5, 15.5, 4.5] }, { path: "M10.7 12.3 21 2M16 7l3 3M18.5 4.5l2 2" }],
  download: [{ path: "M12 3v12M7 10l5 5 5-5M4 21h16" }],
  upload: [{ path: "M12 21V9M7 14l5-5 5 5M4 3h16" }],
  refresh: [
    { path: "M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" },
  ],
  power: [{ path: "M12 2v10" }, { path: "M6.3 6.3a8 8 0 1 0 11.4 0" }],
  star: [{ path: "M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z" }],
  store: [
    { path: "M3 9l1.5-5h15L21 9" },
    { path: "M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0" },
    { path: "M5 11.5V21h14v-9.5" },
    { path: "M10 21v-5h4v5" },
  ],
  wifi: [
    { path: "M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0" },
    { circle: [12, 19, 1] },
  ],
  more: [{ circle: [5, 12, 1.2] }, { circle: [12, 12, 1.2] }, { circle: [19, 12, 1.2] }],
  x: [{ path: "M6 6l12 12M18 6 6 18" }],
  info: [{ circle: [12, 12, 9] }, { path: "M12 11v5M12 8h.01" }],
  alert: [{ path: "M12 3 2 20h20z" }, { path: "M12 9v5M12 17h.01" }],
  grip: [
    { circle: [9, 6, 1] },
    { circle: [15, 6, 1] },
    { circle: [9, 12, 1] },
    { circle: [15, 12, 1] },
    { circle: [9, 18, 1] },
    { circle: [15, 18, 1] },
  ],
  logout: [{ path: "M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3" }],
  globe: [
    { circle: [12, 12, 9] },
    { path: "M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" },
  ],
  calendar: [{ rect: [3, 5, 18, 16, 2] }, { path: "M3 10h18M8 3v4M16 3v4" }],
  list: [{ path: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" }],
  tiles: [
    { rect: [3, 3, 7, 7, 1.5] },
    { rect: [14, 3, 7, 7, 1.5] },
    { rect: [3, 14, 7, 7, 1.5] },
    { rect: [14, 14, 7, 7, 1.5] },
  ],
  fuse: [{ rect: [7, 2, 10, 20, 2] }, { path: "M12 6v12M9.5 9h5M9.5 15h5" }],
  sparkle: [
    { path: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" },
    { path: "M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" },
  ],
  code: [{ path: "M4 17l6-5-6-5M12 19h8" }],
  moon: [{ path: "M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z" }],
  tablet: [{ rect: [4, 2, 16, 20, 2] }, { path: "M11 18h2" }],
  phone: [{ rect: [6, 2, 12, 20, 2.5] }, { path: "M11 18h2" }],
  edit: [{ path: "M4 20h4L19 9l-4-4L4 16z" }, { path: "M13.5 6.5l4 4" }],
  trash: [{ path: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" }],
  filter: [{ path: "M3 5h18l-7 8v6l-4 2v-8z" }],
  link: [
    {
      path: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
    },
  ],
  bell: [{ path: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4z" }, { path: "M10 21h4" }],
  leaf: [{ path: "M5 19c0-9 6-14 15-14 0 9-5 15-14 15" }, { path: "M5 19l7-7" }],
  pause: [{ path: "M8 5v14M16 5v14" }],
  sort: [{ path: "M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4" }],
  menu: [{ path: "M4 6h16M4 12h16M4 18h16" }],
  "panel-l": [{ rect: [3, 4, 18, 16, 2.5] }, { path: "M9 4v16M15.5 9.5 13 12l2.5 2.5" }],
  "panel-r": [{ rect: [3, 4, 18, 16, 2.5] }, { path: "M9 4v16M13.5 9.5 16 12l-2.5 2.5" }],
  box: [{ path: "M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z" }, { path: "M3 7.5l9 4.5 9-4.5M12 12v9" }],
  map: [{ path: "M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z" }, { path: "M9 4v14M15 6v14" }],
  stairs: [{ path: "M3 21h5v-5h5v-5h5V6h3" }],
} satisfies Record<string, readonly IconShape[]>;

export type IconName = keyof typeof ICONS;

export const ICON_NAMES = Object.keys(ICONS) as IconName[];

/** Ältere Symbolnamen aus `views[].icon`, die es im Entwurf nicht gibt; alle anderen heißen gleich */
export const LEGACY_VIEW_ICONS: Readonly<Record<string, IconName>> = { tree: "layers" };

/** Formen zu einem Namen (auch alte Namen); unbekannte Namen → `undefined` */
export function iconShapes(name: string): readonly IconShape[] | undefined {
  const resolved = Object.hasOwn(ICONS, name) ? name : LEGACY_VIEW_ICONS[name];
  return resolved ? ICONS[resolved as IconName] : undefined;
}
