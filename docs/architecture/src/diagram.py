"""Zeichenfläche für die Schaubilder: Kästen, Gruppen, Pfeile und Markierungen mit festen Koordinaten.

Eine Fläche füllt die Bühne einer Seite (1050 × 556 px). Pfeile sind einfache SVG-Linien mit gezeichneter
Spitze, ohne Schatten und Verläufe (Regeln für Vorschau.app, siehe docs/storybooks/README.md).
"""

from __future__ import annotations

import math

from common import icon

W, H = 1050, 556

# Farben je Baustein aus packages/ui/tokens/tokens.json: (kräftig, Tönung, Rand)
KINDS = {
    "core": ("#0b62c4", "#e8f1fb", "#b6d3f2"),
    "shell": ("#7c4dd6", "#efe9fb", "#d3c3f2"),
    "addon": ("#1a7f37", "#e3f3e7", "#a9d8b5"),
    "market": ("#8a5a00", "#fbf0d9", "#ecd39a"),
    "ext": ("#56606b", "#eef1f4", "#c5ccd4"),
    "bad": ("#c4222c", "#fbe4e5", "#e9b8bb"),
}


class Canvas:
    """Sammelt die Teile eines Schaubilds; `html()` liefert die fertige Bühne."""

    def __init__(self) -> None:
        self.groups: list[str] = []
        self.lines: list[str] = []
        self.boxes: list[str] = []
        self.marks: list[str] = []

    def group(self, x: float, y: float, w: float, h: float, label: str, kind: str = "core", note: str = "", lx: float = 14) -> None:
        """`lx` = Einzug der Beschriftung, damit kein Pfeil sie kreuzt."""
        main, tint, border = KINDS[kind]
        extra = f'<em>{note}</em>' if note else ""
        self.groups.append(
            f'<div class="d-group" style="{_rect(x, y, w, h)};background:{tint};border-color:{border}">'
            f'<span class="d-glabel" style="left:{lx}px;color:{main}">{label}{extra}</span></div>'
        )

    def box(self, x: float, y: float, w: float, h: float, title: str, sub: str = "", kind: str = "core",
            ic: str = "", solid: bool = False, top: bool = False, no: int = 0) -> None:
        """`solid` = kräftige Fläche, `top` = Inhalt oben statt mittig, `no` = Schrittnummer statt Icon."""
        main, tint, border = KINDS[kind]
        colors = f"background:{main};border-color:{main};color:#fff" if solid else f"background:#fff;border-color:{border}"
        head = ""
        if no:
            fill = "rgba(255,255,255,.24)" if solid else main
            head = f'<span class="d-step" style="background:{fill}">{no}</span>'
        elif ic:
            chip = "rgba(255,255,255,.18)" if solid else tint
            head = f'<span class="d-ic" style="background:{chip}">{icon(ic, 16, "#fff" if solid else main, 2)}</span>'
        cls = "d-box" + (" d-top" if top else "") + (" d-solid" if solid else "")
        body = f"<b>{title}</b>" + (f"<small>{sub}</small>" if sub else "")
        self.boxes.append(f'<div class="{cls}" style="{_rect(x, y, w, h)};{colors}">{head}<span class="d-tx">{body}</span></div>')

    def raw(self, x: float, y: float, w: float, h: float, html: str, cls: str = "") -> None:
        self.boxes.append(f'<div class="d-raw {cls}" style="{_rect(x, y, w, h)}">{html}</div>')

    def arrow(self, points: list, kind: str = "ext", both: bool = False, dashed: bool = False, head: bool = True) -> None:
        color = KINDS[kind][0]
        dash = ' stroke-dasharray="5 4"' if dashed else ""
        path = " ".join(f"{x},{y}" for x, y in _shorten(points, both, head))
        self.lines.append(f'<polyline points="{path}" fill="none" stroke="{color}" stroke-width="1.8" stroke-linejoin="round"{dash}/>')
        if head:
            self.lines.append(_tip(points[-2], points[-1], color))
        if both:
            self.lines.append(_tip(points[1], points[0], color))

    def label(self, x: float, y: float, text: str, kind: str = "ext") -> None:
        """Beschriftung eines Pfeils, mittig auf (x, y)."""
        main, _, border = KINDS[kind]
        self.marks.append(f'<span class="d-label" style="left:{x}px;top:{y}px;color:{main};border-color:{border}">{text}</span>')

    def text(self, x: float, y: float, w: float, text: str, cls: str = "") -> None:
        self.marks.append(f'<span class="d-text {cls}" style="left:{x}px;top:{y}px;width:{w}px">{text}</span>')

    def pin(self, n: int, x: float, y: float) -> None:
        """Markierung zur Erläuterung mit derselben Nummer, mittig auf (x, y)."""
        self.marks.append(f'<i class="sb-pin d-pin" style="left:{x - 11}px;top:{y - 11}px">{n}</i>')

    def html(self) -> str:
        svg = f'<svg class="d-svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">{"".join(self.lines)}</svg>'
        return "".join(self.groups) + svg + "".join(self.boxes) + "".join(self.marks)


def _rect(x: float, y: float, w: float, h: float) -> str:
    return f"left:{x}px;top:{y}px;width:{w}px;height:{h}px"


def _toward(a: tuple, b: tuple, dist: float) -> tuple:
    """Punkt auf der Strecke a–b, `dist` vor b."""
    length = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
    t = (length - dist) / length
    return (round(a[0] + (b[0] - a[0]) * t, 1), round(a[1] + (b[1] - a[1]) * t, 1))


def _shorten(points: list, both: bool, head: bool) -> list:
    """Linie endet vor der Spitze, damit diese scharf bleibt."""
    pts = list(points)
    if head:
        pts[-1] = _toward(points[-2], points[-1], 7)
    if both:
        pts[0] = _toward(points[1], points[0], 7)
    return pts


def _tip(a: tuple, b: tuple, color: str) -> str:
    angle = math.atan2(b[1] - a[1], b[0] - a[0])
    corners = [(b[0], b[1])]
    for side in (2.65, -2.65):
        corners.append((b[0] + 10 * math.cos(angle + side), b[1] + 10 * math.sin(angle + side)))
    return f'<polygon points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in corners)}" fill="{color}"/>'


CSS = """
.ar-stage{position:relative;height:556px;width:1050px;border-radius:18px;background-color:#f7f8fa;border:1px solid #e5e7eb;
 background-image:radial-gradient(rgba(17,24,39,.06) 1px,transparent 1px);background-size:16px 16px}
.d-group,.d-box,.d-raw,.d-label,.d-text,.d-svg{position:absolute}
.d-svg{left:0;top:0}
.d-group{border:1.5px solid;border-radius:14px}
.d-glabel{position:absolute;left:14px;top:8px;right:10px;font-size:10px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;line-height:1.4;white-space:nowrap}
.d-glabel em{font-style:normal;font-weight:500;letter-spacing:0;text-transform:none;font-size:10.5px;color:#56606b;margin-left:8px}
.d-box{border:1.2px solid;border-radius:10px;display:flex;align-items:center;gap:9px;padding:3px 10px;overflow:hidden}
.d-box.d-top{align-items:flex-start;padding-top:10px}
.d-tx{display:flex;flex-direction:column;min-width:0;flex:1}
.d-box b{font-size:12.2px;font-weight:650;line-height:1.25;color:#111827}
.d-box small{font-size:10.2px;line-height:1.36;color:#4b5563;margin-top:2px}
.d-solid b{color:#fff}.d-solid small{color:rgba(255,255,255,.88)}
.d-ic{width:27px;height:27px;border-radius:8px;display:flex;align-items:center;justify-content:center;flex:none}
.d-step{width:21px;height:21px;border-radius:50%;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;flex:none}
.d-label{transform:translate(-50%,-50%);background:#fff;border:1px solid;border-radius:999px;font-size:9.8px;font-weight:600;padding:1px 9px;white-space:nowrap;line-height:1.5}
.d-text{font-size:10.6px;line-height:1.42;color:#374151}
.d-text.c{text-align:center}
.d-text.h{font-size:10px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#6b7280}
.sb-pin.d-pin{width:22px;height:22px;font-size:11.5px;border-width:2px}
.d-raw code,.d-box code,.d-text code,.sb-l code,.sb-r code,.ar code{font-family:"SF Mono",Menlo,monospace;font-size:.92em;color:inherit}
"""
