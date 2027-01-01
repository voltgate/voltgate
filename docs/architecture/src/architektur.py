"""Architekturdokument von voltgate: Seiten im Stil von Storybook A „Klar“ (A4 quer, Vektorgrafik).

Aufruf über ../build.sh. Rahmen, Icons und Deckblatt-Wellen kommen aus docs/storybooks/src/common.py,
die Zeichenfläche aus diagram.py. Je Seite gibt es eine Funktion; `PAGES` legt die Reihenfolge fest.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parents[1] / "storybooks" / "src"))

from common import SB_CSS, SOLO_JS, icon, logo_mark, waves, write  # noqa: E402

from diagram import CSS as D_CSS, KINDS, Canvas  # noqa: E402

ACCENT = "#0b62c4"
# Tag, an dem die Inhalte zuletzt mit Code und ADRs abgeglichen wurden
STAND = "28.12.2026"


def _api_version() -> str:
    source = (ROOT / "packages/sdk/src/internal/project.ts").read_text(encoding="utf-8")
    match = re.search(r'PLATFORM_API_VERSION = "([^"]+)"', source)
    if not match:
        raise SystemExit("PLATFORM_API_VERSION nicht gefunden (packages/sdk/src/internal/project.ts)")
    return match.group(1)


# Versionen aus dem Repo statt fest: `npm run release` bricht bei einer übrig gebliebenen Core-Version ab
API_VERSION = _api_version()
CORE_VERSION = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
VERSION = f"voltgate {CORE_VERSION} · Plattform-API {API_VERSION}"


# ---------------------------------------------------------------- Seitenrahmen
def foot(no: int) -> str:
    return (f'<footer class="sb-foot">{logo_mark(20, ACCENT)}<span><b>voltgate</b> · Architektur</span>'
            f'<span class="sb-no">{no:02d}</span></footer>')


def page(no: int, eyebrow: str, title: str, desc: str, notes: list, refs: list, stage: str) -> str:
    """Seite mit Kopf, nummerierten Erläuterungen und Schaubild."""
    items = "".join(f'<li><i class="sb-pin sb-pin-s">{i + 1}</i><span>{n}</span></li>' for i, n in enumerate(notes))
    tags = "".join(f"<span>{r}</span>" for r in refs)
    return (
        f'<section class="sb-page sb-story" id="p{no}"><div class="sb-head"><div class="sb-l"><span class="sb-eyebrow">{eyebrow}</span>'
        f'<h1>{title}</h1><p>{desc}</p><div class="sb-refs">{tags}</div></div>'
        f'<div class="sb-r"><span class="sb-lab">Im Schaubild</span><ol>{items}</ol></div></div>'
        f'<div class="ar-stage">{stage}</div>{foot(no)}</section>'
    )


def cover(no: int) -> str:
    art = waves(1123, 520, ["#5aa2ff", "#b48cf5", "#4cc764", "#f5c542"])
    return (
        f'<section class="sb-page sb-cover" id="p{no}" style="background:#0f1216;color:#e7eaee">{art}'
        f'<div class="sb-cv-logo">{logo_mark(54, ACCENT)}<span>voltgate</span></div>'
        '<div class="sb-cv-in"><span class="sb-eyebrow" style="color:#5aa2ff">Architektur in Schaubildern</span>'
        '<h1 class="sb-display">Ein Core.<br><span style="color:#5aa2ff">Viele Addons.</span></h1>'
        '<p class="sb-lead">Wie Core, Shell, Addons und Marktplatz zusammenarbeiten, welche Arten von Addons es gibt '
        "und welchen Weg ein Messwert, ein Schaltbefehl und ein Update nehmen.</p>"
        f'<div class="sb-cv-meta"><span><b>Stand</b>{STAND}</span><span><b>Version</b>{VERSION}</span>'
        "<span><b>Für</b>alle, die voltgate verstehen, erweitern oder prüfen wollen</span></div></div></section>"
    )


# ---------------------------------------------------------------- Überblick
IDEAS = [
    ("Der Core kennt keine Hersteller", "Er misst, entscheidet und schaltet. Shelly, go-e oder Tibber kennt nur das jeweilige Addon."),
    ("Verträge statt Sonderwege", "Addons und Core sprechen über versionierte Schemas. Aus ihnen entstehen Prüfung, Doku und Typen."),
    ("Ein Fehler bleibt, wo er ist", "Jedes Addon mit eigenem Code läuft getrennt. Hängt es, startet der Core es neu und regelt weiter."),
    ("Läuft im eigenen Haus", "Daten und Regelung liegen auf deinem Gerät. Einen Cloud-Dienst des Projekts gibt es nicht."),
]
PARTS = [
    ("core", "bolt", "Core", "Der Dienst im Haus: Geräte, Regelung, Verlauf, Anmeldung und Schnittstelle"),
    ("shell", "monitor", "Shell", "Die Oberfläche im Browser: Rahmen, Navigation und Seiten der Verwaltung"),
    ("addon", "addons", "Addons", "Erweiterungen: Geräte, Funktionen, Ansichten und Sprachen"),
    ("market", "store", "Marktplatz", "Signierte Kataloge, aus denen der Core Addons installiert (in der App: „Marketplace“)"),
    ("ext", "globe", "Außenwelt", "Geräte, Browser, Internetdienste und gemeinsame Werkzeuge"),
]
CONTENTS = [
    ("voltgate im Haus", "03"), ("Core, Shell, Addons", "04"), ("Der Core von innen", "05"), ("Shell und Ansichten", "06"),
    ("Vier Arten von Addons", "07"), ("Aufbau und Laufzeit eines Addons", "08"), ("Capabilities als Vertrag", "09"),
    ("Vom Autor ins Haus: der Marktplatz", "10"), ("Installation und Vertrauen", "11"),
    ("Das Anlagenmodell", "12"), ("Der Regelzyklus", "13"), ("Der Weg der Daten", "14"),
    ("Zugriff und Rechte", "15"), ("Update und Rollback", "16"), ("Repositories und Pakete", "17"), ("Stand und Quellen", "18"),
]


def overview(no: int) -> str:
    ideas = "".join(f'<div class="sb-pr"><span class="sb-pr-n">{k + 1}</span><div><h4>{t}</h4><p>{x}</p></div></div>'
                    for k, (t, x) in enumerate(IDEAS))
    parts = "".join(
        f'<div class="ar-part" style="background:{KINDS[k][1]};border-color:{KINDS[k][2]}">{icon(i, 20, KINDS[k][0], 2)}'
        f'<div><b style="color:{KINDS[k][0]}">{t}</b><small>{x}</small></div></div>' for k, i, t, x in PARTS)
    rows = "".join(f"<tr><td><b>{t}</b></td><td>{p}</td></tr>" for t, p in CONTENTS)
    return (
        f'<section class="sb-page sb-story" id="p{no}"><div class="sb-concept"><div class="sb-cc-l"><span class="sb-eyebrow">Überblick · Idee</span>'
        '<h1>Kleiner Kern, viele Erweiterungen</h1><p class="sb-p">voltgate steuert PV-Anlage, Hausbatterie, Wallbox und schaltbare Geräte '
        "in einem Haushalt. Der Kern bleibt klein und herstellerneutral; was ein Haus zusätzlich braucht, kommt als Addon dazu.</p>"
        f'<div class="sb-prs">{ideas}</div></div>'
        f'<div class="sb-cc-m ar-mid"><span class="sb-lab">Bausteine und ihre Farben</span>{parts}'
        '<p class="ar-hint">Die Farben gelten in allen Schaubildern. Gestrichelte Linien zeigen, was nur bei Bedarf oder bei einem Fehler passiert.</p></div>'
        '<div class="sb-cc-r"><span class="sb-lab">Inhalt</span><table class="sb-map ar-toc"><thead><tr><th>Thema</th><th>Seite</th></tr></thead>'
        f"<tbody>{rows}</tbody></table></div></div>{foot(no)}</section>"
    )


# ---------------------------------------------------------------- System
def system_context(no: int) -> str:
    c = Canvas()
    c.group(20, 128, 196, 300, "Wer greift zu?", "ext")
    c.box(34, 164, 168, 108, "Menschen", "Handy, Laptop oder Wanddisplay im Browser", "shell", "phone")
    c.box(34, 296, 168, 108, "Programme", "z. B. Home Assistant oder eigene Skripte", "ext", "code")
    c.group(330, 128, 390, 300, "voltgate", "core", "ein Linux-Dienst, z. B. auf einem Raspberry Pi")
    c.box(348, 164, 354, 66, "Shell", "Oberfläche; der Core liefert sie aus, sie läuft im Browser", "shell", "monitor", solid=True)
    c.box(348, 246, 354, 78, "Core", "misst, entscheidet, schaltet, speichert, prüft Rechte", "core", "bolt", solid=True)
    c.box(348, 340, 354, 72, "Addons", "sprechen die Sprache der Geräte und Dienste", "addon", "addons", solid=True)
    c.group(834, 90, 196, 376, "Geräte im Haus", "ext")
    for k, (t, s, i) in enumerate([("PV und Speicher", "LG ESS", "sun"), ("Wallbox", "go-e Charger", "car"),
                                   ("Steckdosen, Relais", "Shelly, Tapo", "plug"), ("Netzzähler", "Tibber Pulse", "gauge")]):
        c.box(848, 124 + k * 84, 168, 70, t, s, "ext", i)
    c.group(300, 14, 450, 76, "Internet · fragt der Core", "market")
    for k, (t, i) in enumerate([("Katalog", "store"), ("Releases", "download"), ("Adresssuche", "map")]):
        c.box(312 + k * 143, 38, 139, 42, t, "", "market", i)
    c.group(300, 468, 450, 76, "Internet · fragen die Addons", "addon")
    for k, (t, i) in enumerate([("Strompreise", "tag"), ("PV-Prognose", "cloudsun"), ("Wetter", "cloud")]):
        c.box(312 + k * 143, 492, 139, 42, t, "", "addon", i)
    c.arrow([(202, 197), (348, 197)], "shell", both=True)
    c.label(273, 197, "Seiten, Live-Werte", "shell")
    c.arrow([(202, 285 + 20), (348, 305)], "ext", both=True)
    c.label(273, 305, "REST, WebSocket", "ext")
    c.arrow([(702, 376), (834, 376)], "addon", both=True)
    c.label(777, 376, "lokales Netz", "addon")
    c.arrow([(702, 285), (711, 285), (711, 90)], "core")
    c.arrow([(525, 412), (525, 468)], "addon", both=True)
    for n, x, y in [(1, 330, 128), (2, 348, 246), (3, 348, 340), (4, 834, 90), (5, 300, 14)]:
        c.pin(n, x, y)
    return page(
        no, "S01 · System", "voltgate im Haus",
        "voltgate läuft als ein Dienst im eigenen Netz. Menschen bedienen es im Browser, Programme über dieselbe Schnittstelle. "
        "Mit Geräten und Diensten sprechen nur die Addons.",
        ["Ein Debian-Paket mit eigener Node-Runtime; systemd startet und überwacht den Dienst.",
         "Der Core kennt keine Marke. Er arbeitet mit Fähigkeiten wie „schalten“ oder „messen“.",
         "Jedes Addon übersetzt zwischen Gerät oder Dienst und diesen Fähigkeiten.",
         "Beispiele aus dem offiziellen Katalog; andere Geräte brauchen nur ein weiteres Addon.",
         "Der Core fragt außerhalb des Hauses nur diese drei Dienste. Kartenbilder lädt der Browser. Alles lässt sich umstellen."],
        ["Kontext", "ADR-001", "ADR-034"], c.html())


def core_shell_addons(no: int) -> str:
    c = Canvas()
    c.group(20, 14, 770, 142, "Browser", "shell")
    c.box(36, 42, 236, 100, "Shell", "Rahmen, Navigation und Seiten: Geräte, Haus, Benutzer, Addons, Einstellungen, Konto", "shell", "monitor", solid=True)
    c.box(288, 42, 236, 100, "Ansichten der Addons", "Übersicht, Verlauf, Karten, eigene Seiten; sie erscheinen in den Slots der Shell", "addon", "tiles")
    c.box(540, 42, 234, 100, "Bausteine <code>@voltgate/ui</code>", "Karten, Formulare, Diagramme und Farben für Shell und Ansichten", "shell", "layers")
    c.group(20, 206, 770, 214, "Core", "core", "ein Node-Prozess")
    c.box(36, 234, 738, 44, "Schnittstelle", "REST <code>/api/v1</code> · WebSocket <code>/api/v1/ws</code> · Dateien von Shell und Ansichten", "core", "link", solid=True)
    for k, (t, s, i) in enumerate([("Geräte und Haus", "Verbindungen, Räume, Stromkreise", "plug"), ("Regelung", "Zyklus, Grenzen, Sicherheit", "sliders"),
                                   ("Verlauf", "Messreihen, Sitzungen", "chart"), ("Marketplace", "Kataloge, Installation", "store")]):
        c.box(36 + k * 186, 290, 180, 66, t, s, "core", i)
    c.box(36, 368, 738, 40, "Addon-Host", "startet jedes Addon, prüft seine Nachrichten, startet es bei einem Fehler neu", "core", "shield", solid=True)
    c.group(20, 462, 770, 82, "Addons mit eigenem Code", "addon", "je ein Worker-Thread")
    for k, (t, i) in enumerate([("Shelly", "plug"), ("Tibber", "tag"), ("Strategie Ladeplan", "clock"), ("Benachrichtigungen", "bell")]):
        c.box(36 + k * 186, 488, 180, 44, t, "", "addon", i)
        c.arrow([(126 + k * 186, 462), (126 + k * 186, 408)], "addon", both=True)
    c.label(405, 438, "typisierte Nachrichten (RPC)", "addon")
    for x, text in [(240, "Anfragen (REST)"), (440, "Live-Werte (WebSocket)"), (657, "Module (Import Map)")]:
        c.arrow([(x, 234), (x, 142)], "shell", both=x < 600)
        c.label(x, 181, text, "shell")
    c.group(836, 14, 194, 530, "Gemeinsame Verträge", "ext")
    c.box(850, 42, 166, 62, "<code>@voltgate/sdk</code>", "eine Quelle für alle drei", "ext", "box", solid=True)
    for k, (t, s) in enumerate([("API-Schemas", "Anfragen, Antworten, Ereignisse"), ("Slots und <code>ctx</code>", "was eine Ansicht bekommt"),
                                ("Capabilities", "was ein Gerät kann"), ("RPC", "Nachrichten der Addons"), ("Manifest", "was ein Addon mitbringt")]):
        c.box(850, 120 + k * 84, 166, 70, t, s, "ext")
    for y, kind in [(92, "shell"), (312, "core"), (510, "addon")]:
        c.arrow([(836, y), (790, y)], kind, dashed=False)
    for n, x, y in [(1, 272, 42), (2, 524, 42), (3, 20, 206), (4, 36, 368), (5, 836, 14)]:
        c.pin(n, x, y)
    return page(
        no, "S02 · System", "Core, Shell, Addons",
        "Drei Teile, klar getrennt: Die Shell zeigt, der Core entscheidet, Addons erweitern beide. "
        "Ein Addon kann im Core laufen, im Browser erscheinen oder beides.",
        ["Die Shell hat keinen Sonderweg: Sie nutzt dieselbe Schnittstelle wie jedes andere Programm.",
         "Auch Übersicht und Verlauf sind Addons. So zeigt sich früh, ob der Vertrag reicht.",
         "Nur der Core greift auf Datenbanken zu und gibt Befehle an Geräte frei.",
         "Fällt ein Addon aus, gelten seine Geräte als nicht erreichbar; der Rest läuft weiter.",
         "Alle Schemas liegen einmal im SDK. Daraus entstehen Prüfung, API-Doku und Typen."],
        ["Core", "Shell", "Addons", "ADR-005", "ADR-035"], c.html())


SERVICES = [
    ("Haus und Geräte", "plug", ["Verbindungen und Tests", "Geräte, Räume, Stromkreise", "Anlagenbaum", "Suche im Netzwerk"], "devices assets house site"),
    ("Regelung", "sliders", ["Zyklus und Verteilung", "Aufruf der Strategien", "Sicheres Verhalten", "Ausblick, Entscheidungs-Log"], "control"),
    ("Daten", "chart", ["Messreihen", "Sitzungen der Verbraucher", "Import und CSV", "Ereignisse"], "history events"),
    ("Erweitern", "addons", ["Addon-Host", "Marketplace", "Liste der Ansichten", "Texte aller Sprachen"], "addons catalog i18n"),
    ("Betrieb", "shield", ["Anmeldung und Rechte", "Einstellungen", "Backup", "Update und Diagnose"], "auth settings backup platform"),
]


def core_inside(no: int) -> str:
    c = Canvas()
    c.group(20, 14, 800, 96, "1 · Zugang", "core", "nur Protokoll, keine Fachregeln")
    for k, (t, s, i) in enumerate([("Prüfungen", "Host, Anmeldung, Herkunft, Stufe", "lock"), ("Routen", "REST unter <code>/api/v1</code>", "link"),
                                   ("WebSocket", "Themen mit Live-Werten", "wifi"), ("Dateien", "Shell, Module, Ansichten", "monitor")]):
        c.box(34 + k * 194, 40, 188, 58, t, s, "core", i)
    c.group(20, 142, 800, 240, "2 · Dienste", "core", "die gesamte Fachlogik")
    for k, (t, i, items, dirs) in enumerate(SERVICES):
        lis = "".join(f"<li>{x}</li>" for x in items)
        code = " ".join(f"<code>{d}/</code>" for d in dirs.split())
        c.raw(34 + k * 155.5, 170, 150, 200, f'<div class="ar-svc"><h4>{icon(i, 16, ACCENT, 2)}{t}</h4><ul>{lis}</ul><p>{code}</p></div>')
    c.group(20, 414, 800, 130, "3 · Speicher", "core", "Zugriff nur über Repositories")
    c.box(34, 442, 252, 90, "<code>voltgate.db</code>", "Einstellungen, Benutzer, Addons, Geräte, Haus, Sitzungen", "core", "layers", solid=True)
    c.box(300, 442, 252, 90, "<code>history.db</code>", "Messreihen je Minute, Viertelstunde und Tag", "core", "chart", solid=True)
    c.box(566, 442, 240, 90, "Arbeitsspeicher", "aktuelle Datenpunkte, Verlauf und Entscheidungen der letzten 24 h", "core", "clock")
    c.arrow([(420, 110), (420, 142)], "core")
    c.arrow([(420, 382), (420, 414)], "core")
    c.group(848, 14, 182, 530, "Überall dabei", "ext")
    for k, (t, s, i) in enumerate([("Uhr", "Zeit und Timer nur hier; im Test auch im Zeitraffer", "clock"), ("Log", "eine Zeile je Ereignis, nie mit Geheimnissen", "list"),
                                   ("Ereignisse", "z. B. „Regelung pausiert“, für Addons abonnierbar", "bell"),
                                   ("Geheimnisse", "Zugangsdaten der Addons, verschlüsselt", "key"), ("Texte", "Schlüssel statt fester Sätze, auch in Fehlern", "globe")]):
        c.box(860, 44 + k * 98, 158, 88, t, s, "ext", i)
    for n, x, y in [(1, 20, 14), (2, 20, 142), (3, 264, 370), (4, 20, 414), (5, 848, 14)]:
        c.pin(n, x, y)
    return page(
        no, "S03 · System", "Der Core von innen",
        "Der Core hat drei Schichten. Eine Anfrage läuft immer von oben nach unten: erst Zugang, dann Fachlogik, dann Speicher. "
        "Darum gelten dieselben Regeln für Shell, Skripte und Addons.",
        ["Jede Route nennt die nötige Stufe. Fehlt die Angabe, startet der Core nicht.",
         "Fachregeln stehen nur in Diensten. Die grauen Namen sind Ordner unter <code>packages/core/src</code>.",
         "Die Regelung gehört fest zum Core. Strategien aus Addons machen nur Vorgaben.",
         "Zwei SQLite-Dateien, damit große Messreihen und Konfiguration getrennt bleiben.",
         "Hilfen, die alle Schichten nutzen und die es genau einmal gibt."],
        ["Schichten", "ADR-019", "ADR-035"], c.html())


def _wire(title: str, kind: str, blocks: list, caption: str) -> str:
    """Kleine Seitenskizze: Leiste der Shell links, Blöcke (Höhe, Text, Addon?) rechts."""
    body = "".join(f'<div class="ar-w {"slot" if a else ""}" style="height:{h}px"><code>{t}</code></div>' if a
                   else f'<div class="ar-w" style="height:{h}px">{t}</div>' for h, t, a in blocks)
    return (f'<div class="ar-wire"><div class="ar-wside"><i></i><i></i><i></i><i></i></div><div class="ar-wmain {kind}"><b>{title}</b>{body}</div></div>'
            f'<p class="ar-wcap">{caption}</p>')


def shell_slots(no: int) -> str:
    c = Canvas()
    wires = [
        _wire("Übersicht", "addon", [(48, "Energiefluss, Favoriten", False), (86, "dashboard.card", True)], "Karten, z. B. Strompreis oder PV-Prognose"),
        _wire("Gerätedetail", "shell", [(34, "Vorschau, Regelung", False), (46, "consumer.actions<br>storage.actions", True), (46, "device.detail", True)], "Zusätze an Verbraucher, Speicher oder Verbindung"),
        _wire("Einstellungen", "shell", [(62, "Regelung, Update, Backup", False), (72, "settings.section", True)], "eigene Karte unter „System“"),
        _wire("Eigene Seite", "shell", [(142, "page", True)], "erscheint in der Navigation unter „Betrieb“"),
    ]
    for k, w in enumerate(wires):
        c.raw(20 + k * 258, 34, 236, 244, w)
    c.text(20, 12, 700, "Sechs Steckplätze (Slots) für Ansichten", "h")
    c.text(20, 306, 700, "So kommt eine Ansicht auf den Bildschirm", "h")
    steps = [("Liste holen", "Welche aktiven Addons haben Ansichten, und für welchen Slot?", "core"),
             ("Passt sie zum Haus?", "Fehlt eine nötige Fähigkeit, etwa Strompreise, bleibt sie ausgeblendet.", "shell"),
             ("Modul laden", "Der Browser holt nur den Code des Addons; geteilte Module hat er schon.", "shell"),
             ("Einhängen", "Die Shell setzt das Element (Web Component) in den Slot und gibt ihm <code>ctx</code>.", "shell"),
             ("Leben", "Die Ansicht liest, abonniert und zeigt, mit der Sitzung des Benutzers.", "addon")]
    for k, (t, s, kind) in enumerate(steps):
        c.box(20 + k * 205, 330, 190, 92, t, s, kind, no=k + 1, top=True)
        if k:
            c.arrow([(5 + k * 205, 376), (20 + k * 205, 376)], "ext")
    c.group(20, 446, 498, 98, "Geteilte Module (Import Map)", "shell", "einmal geladen, für alle gleich")
    for k, (t, s) in enumerate([("<code>lit</code>", "Web Components"), ("<code>@voltgate/ui</code>", "Bausteine, Farben"), ("<code>@voltgate/sdk/view</code>", "Hilfen und Typen")]):
        c.box(34 + k * 158, 474, 153, 56, t, s, "shell")
    c.group(532, 446, 498, 98, "Kontext <code>ctx</code>", "addon", "alles, was eine Ansicht braucht")
    for k, (t, s) in enumerate([("<code>api</code>", "lesen, ändern"), ("<code>subscribe</code>", "Live-Werte"), ("<code>t</code>", "Texte"), ("<code>canSwitch</code>", "Rechte")]):
        c.box(546 + k * 119, 474, 113, 56, t, s, "addon")
    c.arrow([(518 - 60, 446), (518 - 60, 422)], "shell")
    c.arrow([(730, 446), (730, 422)], "addon")
    for n, x, y in [(1, 256, 34), (2, 514, 34), (3, 415, 330), (4, 20, 446), (5, 1030, 446)]:
        c.pin(n, x, y)
    return page(
        no, "S04 · System", "Shell und Ansichten",
        "Die Shell zeichnet Rahmen, Navigation und die Seiten der Verwaltung. An festen Stellen lässt sie Platz für Ansichten aus Addons. "
        "Hell, dunkel und Sprache gelten dort automatisch mit.",
        ["Die Übersicht ist selbst eine Ansicht aus einem Pflicht-Addon und bietet einen Slot an.",
         "Violett ist die Shell, grün gestrichelt der Platz eines Addons.",
         "Eine Preiskarte erscheint erst, wenn ein Gerät Preise liefert.",
         "Addons bringen lit und die Bausteine nicht selbst mit. Das hält das Aussehen gleich.",
         "Ansichten laufen ohne Abschottung in der Shell und sehen, was der angemeldete Benutzer sieht."],
        ["Slots", "Web Components", "ADR-029", "ADR-031"], c.html())


# ---------------------------------------------------------------- Addons
TYPES = [
    ("plug", "Geräte", "device", "Verbinden voltgate mit Geräten und Diensten. In der App heißt die Gruppe „Geräte & Dienste“.",
     ["Gerätetypen mit Formular und Test", "Messwerte melden, Befehle ausführen", "Geräte im Netzwerk erkennen"],
     ["Shelly", "Tapo", "go-e", "LG ESS", "Tibber", "Forecast.Solar", "Open-Meteo"]),
    ("sparkle", "Funktionen", "function", "Bringen Logik mit: Strategien für die Regelung oder Abläufe im Hintergrund.",
     ["Strategien machen Vorgaben je Gerät", "auf Ereignisse reagieren", "Verlauf lesen oder importieren"],
     ["Strategie Strompreis", "Strategie Batterie", "Strategie Ladeplan", "Benachrichtigungen", "Umstieg von evcc"]),
    ("tiles", "Ansichten", "view", "Zeigen etwas in der Oberfläche: eine ganze Seite, eine Karte oder einen Zusatz am Gerät.",
     ["Web Component für einen Slot", "Live-Werte über <code>ctx</code>", "braucht keinen Code im Core"],
     ["Übersicht", "Historie", "Preiskarte (Tibber)", "Prognosekarte (Forecast.Solar)"]),
    ("globe", "Sprachen", "locale", "Übersetzen Oberfläche, Meldungen und Texte anderer Addons in eine weitere Sprache.",
     ["nur Textdateien, kein Code", "eine Datei je Namensraum", "erscheint in der Sprachauswahl"],
     ["Deutsch und Englisch sind eingebaut", "z. B. Französisch als Paket"]),
]


def addon_types(no: int) -> str:
    c = Canvas()
    docks = [("Core · Geräte", "Datenpunkte und Befehle", "core", "plug"), ("Core · Regelung", "auch Ereignisse und Verlauf", "core", "sliders"),
             ("Shell · Slots", "Seite, Karte, Zusatz", "shell", "monitor"), ("Core · Texte", "Register für Shell und Meldungen", "core", "list")]
    for k, (ic, name, cat, what, brings, examples) in enumerate(TYPES):
        x = 20 + k * 258
        lis = "".join(f"<li>{b}</li>" for b in brings)
        chips = "".join(f"<span>{e}</span>" for e in examples)
        c.raw(x, 14, 236, 366,
              f'<div class="ar-type"><header>{icon(ic, 22, "#fff", 2)}<b>{name}</b><code>{cat}</code></header><p>{what}</p>'
              f"<h5>Bringt mit</h5><ul>{lis}</ul><h5>Beispiele</h5><div class='ar-chips'>{chips}</div></div>")
        t, s, kind, i = docks[k]
        c.box(x, 416, 236, 52, t, s, kind, i, solid=True)
        c.arrow([(x + 118, 380), (x + 118, 416)], "addon")
        c.pin(k + 1, x, 14)
    c.raw(20, 486, 1010, 58,
          '<div class="ar-combo"><b>Ein Addon darf mehreres sein.</b><span><i>Tibber</i> Gerät + Ansicht</span><span><i>Tapo</i> Gerät + Zusatz im Detail</span>'
          "<span><i>Umstieg von evcc</i> Funktion + eigene Seite</span></div>")
    c.pin(5, 20, 486)
    return page(
        no, "A01 · Addons", "Vier Arten von Addons",
        "Die Art eines Addons sagt, wo es andockt. Sie steht als Kategorie im Manifest und sortiert Marktplatz und Addon-Seite. "
        "Paket, Installation und Updates sind für alle gleich.",
        ["Geräte liefern Messwerte und nehmen Befehle an. Auch Tarif, Prognose und Wetter zählen dazu.",
         "Eine Strategie schaltet nie selbst. Sie macht Vorgaben, der Core entscheidet.",
         "Übersicht und Historie sind Pflicht und lassen sich nicht entfernen.",
         "Sprachpakete sind vorgesehen und als Vorlage da; im Katalog steht noch keines.",
         "Die Kategorien schließen sich nicht aus."],
        ["device", "function", "view", "locale", "ADR-012"], c.html())


def addon_runtime(no: int) -> str:
    c = Canvas()
    c.group(20, 14, 250, 530, "Paket (ZIP)", "addon")
    files = [("<code>voltgate-addon.json</code>", "Manifest: Version, Kategorien, Gerätetypen, Rechte", "list"), ("<code>worker.mjs</code>", "Code für den Core (optional)", "code"),
             ("<code>views/*.js</code>", "Ansichten (optional)", "tiles"), ("<code>i18n/de.json</code>, <code>en.json</code>", "alle Texte als Schlüssel", "globe"),
             ("<code>LICENSE</code>", "samt Lizenzen der enthaltenen Pakete", "shield")]
    targets = [("Prüfung", "Passt die Plattform-Version? Welche Rechte?", "core", "check"), ("Worker-Thread", "getrennt vom Core, 128 MB Heap", "addon", "bolt"),
               ("Browser", "lädt sie für den passenden Slot", "shell", "monitor"), ("Textregister", "Sprache → Englisch → Schlüssel", "core", "list")]
    for k, (t, s, i) in enumerate(files):
        c.box(34, 42 + k * 100, 222, 80, t, s, "addon", i)
    for k, (t, s, kind, i) in enumerate(targets):
        c.box(346, 42 + k * 100, 216, 80, t, s, kind, i, solid=k == 1)
        c.arrow([(256, 82 + k * 100), (346, 82 + k * 100)], "addon")
    c.group(660, 14, 370, 330, "Gespräch zwischen Core und Worker", "core", "RPC")
    down = [("device.configure", "Verbindung starten"), ("device.command", "Befehl ausführen"), ("strategy.evaluate", "Vorgaben erfragen"), ("http.request", "eigene Route des Addons")]
    up = [("datapoints.publish", "neue Messwerte"), ("device.status", "erreichbar oder Fehler"), ("history.query", "Verlauf lesen"), ("events.emit", "eigenes Ereignis")]
    for y, head, rows, cls in [(42, "Core → Addon", down, "core"), (192, "Addon → Core", up, "addon")]:
        lis = "".join(f"<li><code>{a}</code><span>{b}</span></li>" for a, b in rows)
        c.raw(674, y, 342, 140, f'<div class="ar-rpc {cls}"><h5>{head}</h5><ul>{lis}</ul></div>')
    c.arrow([(562, 182), (660, 182)], "addon", both=True)
    c.group(600, 372, 430, 172, "Überwachung", "core", "für jedes Addon einzeln")
    for k, (t, s, kind) in enumerate([("Lebenszeichen", "alle 5 s", "core"), ("3-mal keine Antwort", "beenden, Geräte „offline“", "bad"), ("Neustart", "nach 1 s, dann immer später, höchstens 5 min", "addon")]):
        c.box(614 + k * 138, 404, 126, 84, t, s, kind)
        if k:
            c.arrow([(602 + k * 138, 446), (614 + k * 138, 446)], "ext")
    c.arrow([(953, 488), (953, 518), (677, 518), (677, 488)], "ext", dashed=True)
    c.label(815, 518, "läuft wieder")
    c.box(346, 464, 216, 80, "Seitenprozess", "statt Worker, für Protokolle aus anderen Sprachen", "addon", "box")
    c.arrow([(562, 504), (581, 504), (581, 182)], "addon", dashed=True, head=False)
    for n, x, y in [(1, 256, 42), (2, 346, 142), (3, 660, 14), (4, 600, 372), (5, 346, 464)]:
        c.pin(n, x, y)
    return page(
        no, "A02 · Addons", "Aufbau und Laufzeit eines Addons",
        "Ein Addon ist ein Ordner mit Manifest, als ZIP gepackt. Jeder Teil hat sein Ziel: Code im Core, Ansichten im Browser, Texte im Register. "
        "Der Core erfährt alles Wichtige aus dem Manifest, bevor Code läuft.",
        ["Formulare stehen im Manifest als Schema; die Shell zeichnet daraus die Eingabefelder.",
         "Ein Addon sieht keine Datenbank, nur eigenen Speicher, eigene Zugangsdaten und seinen Ordner.",
         "Eine Auswahl der Nachrichten. Der Core prüft jede gegen ihr Schema.",
         "Das schützt vor Abstürzen und Endlosschleifen, nicht vor Absicht: Eine Sandbox gibt es nicht.",
         "Dieselben Nachrichten laufen dann über Standard-Ein- und -Ausgabe."],
        ["Manifest", "Worker", "RPC", "ADR-007"], c.html())


CAPS = [("meter.power", "gauge", "Messen, Energiefluss, Verlauf"), ("switch", "power", "Ein- und Ausschalten"), ("charger", "car", "Laden freigeben, Ladestrom"),
        ("charger.phases", "bolt", "1 oder 3 Phasen"), ("battery", "battery", "Ladestand, Leistung"), ("battery.control", "sliders", "Halten, Netzladen"),
        ("tariff.prices", "tag", "günstige Zeiten"), ("forecast.pv", "cloudsun", "Planung mit PV"), ("weather", "cloud", "Anzeige")]
CAP_ROWS = [("Shelly", "Steckdose, Relais, Zähler", "0 1"), ("Tapo", "Steckdose", "0 1"), ("go-e", "Wallbox", "0 2 3"), ("LG ESS", "PV und Speicher", "0 4 5"),
            ("LG ESS", "Netzzähler", "0"), ("Tibber", "Pulse (Netzzähler)", "0"), ("Tibber", "Tarif", "6"), ("Forecast.Solar", "Dachfläche", "7"), ("Open-Meteo", "Wetter", "8")]


def capabilities(no: int) -> str:
    c = Canvas()
    for x, w, t, s, kind, i in [(20, 200, "Gerät", "mit eigener Sprache", "ext", "plug"), (290, 200, "Addon", "übersetzt", "addon", "addons"),
                                (560, 200, "Capability", "z. B. <code>switch@1</code>", "core", "link"), (830, 200, "Regelung, Ansichten", "kennen nur den Vertrag", "core", "sliders")]:
        c.box(x, 14, w, 56, t, s, kind, i, solid=t in ("Addon", "Capability"))
    for x in (220, 490, 760):
        c.arrow([(x, 42), (x + 70, 42)], "ext", both=True)
    head = "".join(f"<th>{icon(i, 17, ACCENT, 2)}<code>{n}</code></th>" for n, i, _ in CAPS)
    rows = ""
    for name, what, has in CAP_ROWS:
        marks = {int(v) for v in has.split()}
        cells = "".join(f'<td>{"<i></i>" if k in marks else ""}</td>' for k in range(len(CAPS)))
        rows += f"<tr><th><b>{name}</b> {what}</th>{cells}</tr>"
    use = "".join(f"<td>{u}</td>" for _, _, u in CAPS)
    c.raw(20, 92, 1010, 452, f'<table class="ar-caps"><thead><tr><th>Gerätetyp</th>{head}</tr></thead><tbody>{rows}'
                             f'<tr class="use"><th><b>Wofür</b></th>{use}</tr></tbody></table>')
    for n, x, y in [(1, 560, 14), (2, 268, 92), (3, 20, 232), (4, 20, 544 - 62)]:
        c.pin(n, x, y)
    return page(
        no, "A03 · Addons", "Capabilities als Vertrag",
        "Eine Capability beschreibt, was ein Gerät kann: welche Werte es meldet und welche Befehle es annimmt. "
        "Darum funktioniert die Regelung mit jeder Marke, sobald ein Addon den Vertrag erfüllt.",
        ["Jede Capability trägt eine Version (<code>@1</code>). Inkompatible Änderungen bekommen eine neue Nummer. In der Tabelle gilt überall <code>@1</code>.",
         "Jeder Wert hat Einheit, Zeitstempel und Qualität: gut, veraltet oder Fehler. Entschieden wird nur mit guten Werten.",
         "Die Punkte zeigen, was ein Typ höchstens kann. Was dein Gerät wirklich kann, erkennt der Verbindungstest.",
         "Ein Befehl gilt erst als ausgeführt, wenn das Gerät den neuen Zustand meldet. Tarif, Prognose und Wetter gelten fürs ganze Haus."],
        ["Datenpunkte", "Befehle", "ADR-009"], c.html())


# ---------------------------------------------------------------- Marktplatz
def market_flow(no: int) -> str:
    c = Canvas()
    lanes = [("Autor", "addon", "eigenes Repository", [("Anlegen", "<code>create-addon</code> mit Vorlage je Art", "plus"), ("Bauen und testen", "<code>voltgate-addon dev</code> mit simulierter Anlage", "code"),
                                                       ("Packen", "<code>voltgate-addon pack</code> erzeugt ZIP und Katalog-Eintrag", "box"), ("Veröffentlichen", "ZIP als Datei eines GitHub-Release", "upload")]),
             ("Katalog", "market", "voltgate-catalog", [("Pull Request", "ein Eintrag je Addon: <code>addons/&lt;id&gt;.yaml</code>", "edit"), ("Automatische Prüfung", "Prüfsumme, Manifest, Lizenz, Abhängigkeiten", "search"),
                                                         ("Freigabe", "Review, dann Signieren von Hand bestätigen", "user"), ("Signierter Index", "<code>index.json</code> und Signatur auf GitHub Pages", "key")]),
             ("Dein Haus", "core", "voltgate", [("Index laden", "beim Start und stündlich, Signatur prüfen", "refresh"), ("Marketplace", "suchen, Empfehlungen, Updates", "store"),
                                               ("Installieren", "ZIP laden und gegen die Prüfsumme prüfen", "download"), ("Addon läuft", "Aktivieren, Einrichten, Nutzen", "check")])]
    for j, (name, kind, note, steps) in enumerate(lanes):
        y = 14 + j * 191
        c.group(20, y, 1000, 148, name, kind, note)
        for k, (t, s, i) in enumerate(steps):
            c.box(36 + k * 246, y + 38, 212, 92, t, s, kind, no=j * 4 + k + 1, solid=(j, k) in ((1, 3),))
            if k:
                c.arrow([(2 + k * 246, y + 84), (36 + k * 246, y + 84)], kind)
    c.arrow([(860, 144), (860, 178), (226, 178), (226, 243)], "addon")
    c.label(500, 178, "Katalog-Eintrag mit Adresse und Prüfsumme der ZIP", "addon")
    c.arrow([(860, 335), (860, 369), (226, 369), (226, 434)], "market")
    c.label(400, 369, "Index mit Signatur", "market")
    c.arrow([(986, 98), (1036, 98), (1036, 384), (634, 384), (634, 434)], "addon", dashed=True)
    c.label(930, 384, "ZIP direkt vom Release", "addon")
    for n, x, y in [(1, 528, 52), (2, 282, 243), (3, 774, 243), (4, 36, 526), (5, 1036, 178)]:
        c.pin(n, x, y)
    return page(
        no, "M01 · Marktplatz", "Vom Autor ins Haus",
        "Der Marktplatz ist kein Server mit Konten, sondern ein signiertes Verzeichnis. Es sagt, welche Addons es gibt, wo ihre Pakete liegen "
        "und welche Prüfsumme sie haben. Den Rest erledigt dein voltgate selbst.",
        ["Der Eintrag entsteht beim Packen von selbst: Adresse, Prüfsumme, Release-Hinweise.",
         "Die Prüfung lädt das Paket und vergleicht es mit dem Eintrag.",
         "Autoren brauchen keinen Schlüssel. Signiert wird der Index mit allen Prüfsummen.",
         "Der öffentliche Schlüssel des Katalogs steckt fest im Core. Einen falsch signierten Index verwirft er.",
         "Die Pakete selbst liegen nicht im Katalog. Die signierte Prüfsumme deckt jede nachträgliche Änderung auf."],
        ["Katalog", "minisign", "SHA-256", "ADR-008"], c.html())


def market_install(no: int) -> str:
    c = Canvas()
    c.text(20, 10, 300, "Wege zu einem Addon", "h")
    for k, (t, s, i) in enumerate([("Marketplace", "suchen, Empfehlung „Passt zu deinem Haus“", "store"), ("Gerät hinzufügen", "Hersteller wählen, Addon kommt mit", "plus"),
                                   ("Gefunden im Netzwerk", "voltgate sieht ein Gerät und schlägt das Addon vor", "wifi")]):
        c.box(20 + k * 262, 30, 246, 58, t, s, "market", i)
        c.arrow([(143 + k * 262, 88), (143 + k * 262, 108)], "market", head=False)
    c.arrow([(667, 108), (108, 108), (108, 160)], "market")
    c.box(806, 30, 224, 58, "ZIP hochladen", "ohne Katalog, Stufe „Lokal“", "ext", "upload")
    c.group(20, 132, 676, 140, "Bis hier ändert sich nichts", "core", lx=212)
    c.group(706, 132, 324, 140, "Ab hier ändert sich etwas", "addon")
    steps = [("Plan", "Abhängigkeiten auflösen, Konflikte melden", "core"), ("Bestätigen", "bei fremder Herkunft oder heiklen Rechten", "core"), ("Alles laden", "ein Paket nach dem anderen", "core"),
             ("Alles prüfen", "Prüfsumme, Id, Version, Rechte, Plattform", "core"), ("Installieren", "Abhängigkeiten zuerst", "addon"), ("Aktivieren", "Worker und Ansichten starten", "addon")]
    xs = [34, 201, 368, 535, 720, 876]
    for k, (t, s, kind) in enumerate(steps):
        w = 148 if k < 4 else 140
        c.box(xs[k], 160, w, 96, t, s, kind, no=k + 1, top=True)
        if k:
            c.arrow([(xs[k - 1] + (148 if k - 1 < 4 else 140), 208), (xs[k], 208)], "ext")
    c.arrow([(609, 256), (609, 300)], "bad", dashed=True)
    c.arrow([(790, 256), (790, 300)], "bad", dashed=True)
    c.box(400, 300, 296, 42, "Fehler: Abbruch, alles bleibt wie zuvor", "", "bad", "x")
    c.box(706, 300, 324, 42, "Fehler: Neues wird wieder entfernt", "", "bad", "refresh")
    c.text(20, 356, 400, "Wem vertraust du? Vier Stufen", "h")
    for k, (t, s, kind, i) in enumerate([("Offiziell", "vom voltgate-Projekt, im offiziellen Katalog", "addon", "check"), ("Community", "von anderen, nach Review im offiziellen Katalog", "core", "users"),
                                         ("Von Dritten", "aus einem Katalog, den der Admin mit Schlüssel hinzugefügt hat", "market", "alert"), ("Lokal", "selbst als ZIP hochgeladen", "ext", "upload")]):
        c.box(20 + k * 256, 376, 242, 62, t, s, kind, i)
    c.group(20, 456, 1010, 88, "Rechte im Manifest", "ext", "der Marketplace zeigt sie vor der Installation")
    for k, (t, s, i) in enumerate([("Netzwerk", "welche Adressen (zur Information)", "globe"), ("Standort", "ohne Recht keine Koordinaten", "pin"),
                                   ("Verlauf schreiben", "mit Bestätigung", "chart"), ("Dateien annehmen", "mit Bestätigung", "upload")]):
        c.box(34 + k * 248, 482, 238, 50, t, s, "ext", i)
    for n, x, y in [(1, 544, 30), (2, 201, 160), (3, 535, 160), (4, 262, 376), (5, 20, 456)]:
        c.pin(n, x, y)
    return page(
        no, "M02 · Marktplatz", "Installation und Vertrauen",
        "Der Core lädt und prüft erst alles, bevor er etwas ändert. So bleibt nach einem Fehler kein halb installiertes Addon zurück. "
        "Installieren darf nur der Admin.",
        ["Der Katalog nennt auch Gerätetypen. Darum findet voltgate Addons, die noch fehlen.",
         "Offizielle Addons ohne heikle Rechte brauchen keine zusätzliche Bestätigung.",
         "Weichen die Rechte im Paket vom Katalog ab, bricht der Core ab.",
         "Die Stufe steht an jedem Addon. Ein Addon läuft mit den Rechten des Dienstes, die Herkunft zählt also.",
         "Der Core setzt Standort, Verlauf und Dateien durch. Die Netzwerkangabe schafft nur Transparenz."],
        ["Plan", "Stufen", "Berechtigungen", "ADR-008", "ADR-011"], c.html())


# ---------------------------------------------------------------- Betrieb
def site_model(no: int) -> str:
    c = Canvas()
    c.group(20, 14, 260, 418, "Verbindungen", "addon", "je ein Gerätetyp")
    conns = [("Tibber Pulse", "misst", 42, 62, "gauge"), ("LG ESS", "misst, Speicher lesen und steuern", 124, 138, "sun"),
             ("go-e Charger", "laden, Phasen, messen", 282, 62, "car"), ("Shelly Plug", "schalten, messen", 358, 62, "plug")]
    for t, s, y, h, i in conns:
        c.box(34, y, 232, h, t, s, "addon", i)
    c.group(360, 14, 290, 418, "Geräte", "core", "mit Funktion, Raum, Stromkreis")
    devs = [("Netzanschluss", "Netz", "grid"), ("PV-Dach", "Erzeuger", "sun"), ("Hausbatterie", "Speicher", "battery"), ("Wallbox", "Verbraucher · Garage", "car"), ("Waschmaschine", "Verbraucher · Waschküche", "washer")]
    for k, (t, s, i) in enumerate(devs):
        c.box(374, 42 + (0, 82, 158, 240, 316)[k], 262, 62, t, s, "core", i)
    for y1, y2 in [(73, 73), (155, 155), (231, 231), (313, 313), (389, 389)]:
        c.arrow([(266, y1), (374, y2)], "addon")
    c.group(730, 14, 300, 530, "Anlagenbaum", "core", "abgeleitet, nur lesbar")
    tree = [(744, 44, "Netz", "Grenze des Anschlusses", "grid", True), (784, 118, "PV-Dach", "", "sun", False), (784, 170, "Hausbatterie", "", "battery", False),
            (784, 226, "Kreis Garage", "Grenze des Kreises", "fuse", True), (824, 300, "Wallbox", "", "car", False), (784, 356, "Kreis Waschküche", "Grenze des Kreises", "fuse", True), (824, 430, "Waschmaschine", "", "washer", False)]
    for x, y, t, s, i, solid in tree:
        c.box(x, y, 1016 - x, 58 if s else 42, t, s, "core", i, solid=solid)
    for y in (139, 191, 255, 385):
        c.arrow([(764, 102), (764, y), (784, y)], "core", head=False)
    c.arrow([(804, 284), (804, 321), (824, 321)], "core", head=False)
    c.arrow([(804, 414), (804, 451), (824, 451)], "core", head=False)
    c.arrow([(650, 223), (730, 223)], "core")
    c.label(690, 223, "ergibt", "core")
    c.box(360, 464, 290, 80, "Haus", "Etagen, Räume, Stromkreise mit Grenzen, Netzgrenzen, Standort", "core", "home")
    c.arrow([(650, 504), (730, 504)], "core")
    c.arrow([(505, 464), (505, 432)], "core")
    c.box(20, 464, 260, 80, "„Schalten erlauben“", "Ohne diese Erlaubnis misst voltgate einen Verbraucher nur. Neue starten ohne.", "ext", "lock")
    c.arrow([(280, 487), (320, 487), (320, 334), (374, 334)], "ext", dashed=True)
    c.arrow([(320, 409), (374, 409)], "ext", dashed=True)
    for n, x, y in [(1, 266, 42), (2, 266, 124), (3, 636, 42), (4, 730, 14), (5, 20, 464)]:
        c.pin(n, x, y)
    return page(
        no, "B01 · Betrieb", "Das Anlagenmodell",
        "Ein Addon liefert Verbindungen. Der Admin macht daraus Geräte mit Bedeutung und ordnet sie ein. "
        "Den Baum, mit dem die Regelung rechnet, leitet der Core selbst ab. Das Beispiel ist erfunden.",
        ["Eine Verbindung ist der technische Zugang: Adresse, Zugangsdaten, erkannte Fähigkeiten.",
         "Eine Verbindung kann mehrere Geräte tragen, hier PV und Speicher.",
         "Funktionen: Netz, Erzeuger, Speicher, Verbraucher, Messpunkt, Dienst. Jede Fähigkeit gehört höchstens einem Gerät.",
         "Grenzen gelten entlang des Pfads: Die Wallbox darf weder den Kreis Garage noch den Netzanschluss überlasten.",
         "Die Erlaubnis gibt nur der Admin. Speicher brauchen sie nicht."],
        ["Verbindung", "Gerät", "Stromkreis", "ADR-013"], c.html())


LADDER = [
    ("Erlaubnis", "Ohne „Schalten erlauben“ oder im Schattenbetrieb sendet voltgate keinen Schaltbefehl.", "ext"),
    ("Grenzen der Stromkreise", "Sie gelten immer, auch im Modus „An“. Wird es eng, geht ein Verbraucher aus oder lädt langsamer.", "bad"),
    ("Dein Modus: An oder Aus", "Was du ausdrücklich einstellst, geht vor Strategien und Automatik.", "core"),
    ("Sicherer Zustand", "Fehlt der Netzwert zu lange, gilt je Gerät im Modus „Smart“: aus, an oder halten.", "market"),
    ("Vorgaben der Strategien", "Nur im Modus „Smart“. Bei Widerspruch gewinnt die eingestellte Reihenfolge.", "addon"),
    ("PV-Überschuss", "Den Rest verteilt der Core nach Priorität der Verbraucher.", "core"),
]


def control_cycle(no: int) -> str:
    c = Canvas()
    c.group(20, 96, 1010, 126, "Regelzyklus im Core", "core", "alle 10 s", lx=182)
    steps = [("Einlesen", "Werte mit Qualität und Alter"), ("Abbild bauen", "Netz, PV, Speicher, Verbraucher"), ("Strategien fragen", "alle zugleich, höchstens 2 s"),
             ("Verteilen", "Überschuss nach Priorität"), ("Absichern", "Grenzen, Ausfälle, Startphase"), ("Schalten", "nur was sich ändert")]
    for k, (t, s) in enumerate(steps):
        c.box(34 + k * 165, 124, 152, 82, t, s, "core", no=k + 1, top=True)
        if k:
            c.arrow([(21 + k * 165, 165), (34 + k * 165, 165)], "core")
    c.box(34, 14, 152, 48, "Geräte-Addons", "melden Werte", "addon", "plug")
    c.box(364, 14, 152, 48, "Strategien", "aus Addons", "addon", "sparkle")
    c.box(859, 14, 152, 48, "Geräte-Addons", "führen Befehle aus", "addon", "plug")
    c.arrow([(110, 62), (110, 124)], "addon")
    c.arrow([(440, 62), (440, 124)], "addon", both=True)
    c.arrow([(935, 124), (935, 62)], "addon")
    c.arrow([(935, 206), (935, 240), (110, 240), (110, 206)], "core")
    c.label(522, 240, "nächster Zyklus", "core")
    c.text(20, 262, 500, "Wer entscheidet? Oben geht vor", "h")
    for k, (t, s, kind) in enumerate(LADDER):
        c.box(20 + k * 14, 282 + k * 44.5, 710 - k * 14, 39, t, s, kind, no=k + 1)
    c.group(770, 282, 260, 262, "Ergebnis je Zyklus", "core")
    for k, (t, s, i) in enumerate([("Befehl", "gilt erst nach Bestätigung durch das Gerät", "power"), ("Begründung", "im Entscheidungs-Log der letzten 24 h", "list"), ("Messwerte", "für Verlauf und Live-Anzeige", "chart")]):
        c.box(784, 312 + k * 76, 232, 64, t, s, "core", i)
    c.arrow([(730, 400), (770, 400)], "core")
    for n, x, y in [(1, 364, 14), (2, 529, 124), (3, 730, 282), (4, 770, 282)]:
        c.pin(n, x, y)
    return page(
        no, "B02 · Betrieb", "Der Regelzyklus",
        "Alle zehn Sekunden liest der Core die Anlage, fragt die Strategien und entscheidet neu. Ohne Strategien nutzt er allein den PV-Überschuss. "
        "Im Zweifel gilt: nicht aus dem Netz laden, aber nichts abschalten, was du eingeschaltet hast.",
        ["Strategien sehen ein schreibgeschütztes Abbild. Antwortet eine nicht rechtzeitig, fehlen nur ihre Vorgaben.",
         "Der Core schont Geräte: Mindestlaufzeiten, Sperrzeiten und Phasenwechsel der Wallbox nur ohne Strom.",
         "Im Schattenbetrieb läuft alles gleich, voltgate schaltet aber nichts. So lässt es sich neben einem anderen System erproben.",
         "Jede Entscheidung trägt einen Grund, den die Oberfläche in deiner Sprache zeigt."],
        ["Modus Smart", "Strategien", "ADR-014", "ADR-015"], c.html())


def data_flow(no: int) -> str:
    c = Canvas()
    for x, t, s, kind, i in [(20, "Gerät", "z. B. Netzzähler", "ext", "gauge"), (226, "Addon", "rechnet in W, Wh, A um", "addon", "addons")]:
        c.box(x, 180, 166, 70, t, s, kind, i)
    c.box(432, 180, 186, 70, "Datenpunkte", "letzter Wert, Zeit, Qualität", "core", "layers", solid=True)
    c.arrow([(186, 215), (226, 215)], "ext")
    c.arrow([(392, 215), (432, 215)], "addon")
    c.group(690, 14, 340, 116, "Jetzt", "shell", "in Sekunden")
    c.box(704, 42, 146, 74, "WebSocket", "Themen abonnieren", "core", "wifi")
    c.box(870, 42, 146, 74, "Anzeige", "Energiefluss, Geräte", "shell", "monitor")
    c.arrow([(850, 79), (870, 79)], "shell")
    c.arrow([(525, 180), (525, 79), (704, 79)], "core")
    c.group(690, 156, 340, 118, "Entscheiden", "core", "alle 10 s")
    c.box(704, 184, 146, 76, "Regelung", "ein Abbild je Zyklus", "core", "sliders")
    c.box(870, 184, 146, 76, "Befehl", "zurück über das Addon", "addon", "power")
    c.arrow([(850, 222), (870, 222)], "core")
    c.arrow([(618, 215), (704, 215)], "core")
    c.group(20, 300, 1010, 116, "Verlauf", "core", "eine Probe nach jedem Zyklus", lx=126)
    chain = [("Ringpuffer", "24 h im Arbeitsspeicher", "clock"), ("Verdichten", "Minute, Viertelstunde, Tag", "sort"), ("Schreiben", "gesammelt, schont die SD-Karte", "download"),
             ("<code>history.db</code>", "Minutenwerte 90 Tage, übrige ohne Ablauf", "layers"), ("Ansicht Verlauf", "Diagramme, Sitzungen, CSV", "chart")]
    for k, (t, s, i) in enumerate(chain):
        c.box(34 + k * 199, 328, 186, 74, t, s, "addon" if k == 4 else "core", i, solid=k == 3)
        if k:
            c.arrow([(21 + k * 199, 365), (34 + k * 199, 365)], "core")
    c.arrow([(777, 260), (777, 287), (127, 287), (127, 328)], "core")
    c.group(20, 440, 1010, 104, "<span style='text-transform:none'>voltgate.db</span>", "core", "alles, was nicht Messreihe ist")
    for k, (t, s, i) in enumerate([("Haus und Geräte", "Räume, Kreise, Verbindungen", "home"), ("Benutzer", "Rollen, Freigaben, Tokens", "users"), ("Addons", "Zustand, eigener Speicher, Zugangsdaten", "addons"),
                                   ("Einstellungen", "Regelung, Strategien, System", "sliders"), ("Sitzungen", "Ladevorgänge, Laufzeiten", "car")]):
        c.box(34 + k * 199, 468, 186, 62, t, s, "core", i)
    for n, x, y in [(1, 226, 180), (2, 432, 180), (3, 690, 14), (4, 432, 328), (5, 20, 440)]:
        c.pin(n, x, y)
    return page(
        no, "B03 · Betrieb", "Der Weg der Daten",
        "Ein Messwert geht drei Wege: sofort in die Anzeige, im nächsten Zyklus in die Regelung und verdichtet in den Verlauf. "
        "Alles liegt lokal in zwei SQLite-Dateien.",
        ["Das Addon rechnet in feste Einheiten und Vorzeichen um. Am Netz heißt positiv: Bezug.",
         "Die Qualität ist „gut“, „veraltet“ (nichts Neues mehr) oder „Fehler“.",
         "Wer ein Thema abonniert, bekommt zuerst den aktuellen Stand, dann jede Änderung.",
         "Geschrieben wird in Abständen und beim Beenden. Wie lange Minutenwerte bleiben, ist einstellbar.",
         "Das Backup der Konfiguration enthält Passwörter und Tokens nur als Hash."],
        ["SQLite", "Live", "Verlauf", "ADR-019"], c.html())


ACCESS = [
    ("Werte und Verlauf ansehen", "ja", "ja", "ja, abschaltbar", "ab <code>read</code>"),
    ("Geräte schalten", "alle mit Erlaubnis", "nur freigegebene", "nein", "ab <code>control</code>"),
    ("Haus, Geräte, Benutzer, Addons, Einstellungen pflegen", "ja", "nein", "nein", "nur <code>admin</code>"),
]


def access(no: int) -> str:
    c = Canvas()
    c.group(20, 14, 180, 268, "Wer fragt?", "ext")
    for k, (t, s, i) in enumerate([("Shell", "mit Sitzung", "monitor"), ("Wanddisplay", "ohne Anmeldung", "tablet"), ("Programm", "mit API-Token", "code")]):
        c.box(34, 44 + k * 78, 152, 64, t, s, "ext", i)
    c.group(240, 14, 790, 268, "Prüfungen im Core", "core", "in dieser Reihenfolge")
    gates = [("Host", "Ist der Name erlaubt? Schützt vor fremden Seiten, die auf dein Netz zeigen."), ("Anmeldung", "Sitzung oder Token erkennen; Rolle bei jeder Anfrage neu lesen."),
             ("Herkunft", "Schreiben darf der Browser nur von der eigenen Seite aus."), ("Stufe", "Reicht <code>read</code>, <code>control</code> oder <code>admin</code> für diese Route?"),
             ("Freigabe", "Bei Benutzern: Ist genau dieses Gerät freigegeben?")]
    for k, (t, s) in enumerate(gates):
        c.box(254 + k * 154, 44, 138, 136, t, s, "core", no=k + 1, top=True)
        c.arrow([(200 if not k else 238 + k * 154, 112), (254 + k * 154, 112)], "core")
    c.arrow([(960, 180), (960, 214)], "core")
    c.box(822, 214, 194, 54, "Dienst", "prüft „Schalten erlauben“ und führt aus", "core", "check", solid=True)
    c.box(254, 214, 546, 54, "Abgelehnt", "mit Fehlercode und verständlichem Text; nichts ist passiert", "bad", "x")
    for x in (323, 631, 746):
        c.arrow([(x, 180), (x, 214)], "bad", dashed=True)
    c.arrow([(890, 180), (890, 197), (782, 197), (782, 214)], "bad", dashed=True)
    head = "".join(f"<th>{h}</th>" for h in ("Was?", "Admin", "User", "Ohne Anmeldung", "API-Token"))
    rows = "".join("<tr>" + "".join(f"<td>{'<b>' + v + '</b>' if not k else v}</td>" for k, v in enumerate(r)) + "</tr>" for r in ACCESS)
    c.raw(20, 304, 1010, 140, f'<table class="sb-matrix ar-acc"><thead><tr>{head}</tr></thead><tbody>{rows}</tbody></table>')
    for k, (t, s, i) in enumerate([("Passwörter und Tokens", "nur als Hash gespeichert; Sperre nach Fehlversuchen", "key"), ("Zugangsdaten der Addons", "verschlüsselt; Ansichten bekommen sie nie", "lock"),
                                   ("Offene Verbindungen", "enden mit der Sitzung oder dem Token", "wifi"), ("Dienst ohne Root", "eigener Systembenutzer, Schreibrecht nur fürs Nötige", "shield")]):
        c.box(20 + k * 256, 472, 242, 72, t, s, "ext", i)
    for n, x, y in [(1, 392, 180), (2, 854, 44), (3, 1016, 214), (4, 20, 304), (5, 20, 472)]:
        c.pin(n, x, y)
    return page(
        no, "B04 · Betrieb", "Zugriff und Rechte",
        "Jede Anfrage geht durch dieselben Prüfungen, egal ob sie aus der Shell, von einem Wanddisplay oder aus einem Skript kommt. "
        "Erst danach arbeitet ein Dienst.",
        ["Erlaubt sind IP-Adressen, lokale Namen und Domains, die der Admin einträgt.",
         "Lesen, Schalten und Verwalten sind getrennte Stufen. Routen von Addons nennen ihre Stufe ebenso.",
         "„Schalten erlauben“ am Gerät geht jeder Freigabe vor und gilt auch für Tokens.",
         "Der Admin gibt Usern einzelne Geräte oder ganze Räume frei.",
         "Grundschutz, der unabhängig von der Rolle gilt."],
        ["Rollen", "Stufen", "ADR-020", "ADR-023"], c.html())


def update_flow(no: int) -> str:
    c = Canvas()
    c.group(20, 14, 1010, 124, "Core", "core", "Systembenutzer <code>voltgate</code>, ohne Root")
    for k, (t, s) in enumerate([("Release finden", "signierte Beschreibung von GitHub laden und prüfen"), ("Admin klickt „Update“", "Release-Hinweise stehen dabei"),
                                ("Anforderung ablegen", "nur eine kleine Datei mit der Version")]):
        c.box(34 + k * 250, 42, 226, 82, t, s, "core", no=k + 1)
        if k:
            c.arrow([(10 + k * 250, 83), (34 + k * 250, 83)], "core")
    c.box(790, 42, 226, 82, "Fortschritt", "die Shell zeigt den Status des Updaters", "shell", "monitor")
    c.group(20, 186, 1010, 134, "Updater", "market", "eigenes Programm mit Root-Rechten, von systemd gestartet", lx=142)
    for k, (t, s) in enumerate([("Erneut prüfen", "Signatur, Version, Größe, Prüfsumme"), ("Sichern", "Kopie beider Datenbanken, altes Paket bereitlegen"),
                                ("Installieren", "Debian-Paket, Neustart des Dienstes"), ("Warten", "bis 120 s auf ein Lebenszeichen der neuen Version")]):
        c.box(34 + k * 250, 218, 226, 86, t, s, "market", no=k + 4)
        if k:
            c.arrow([(10 + k * 250, 261), (34 + k * 250, 261)], "market")
    c.arrow([(647, 124), (647, 164), (147, 164), (147, 218)], "core")
    c.label(400, 164, "systemd sieht die Datei und startet den Updater", "core")
    c.arrow([(903, 218), (903, 124)], "market")
    c.label(903, 164, "Status", "market")
    c.box(690, 362, 340, 72, "Gesund: fertig", "ältere Sicherungen aufräumen, neues Paket merken", "addon", "check", solid=True)
    c.box(300, 362, 340, 72, "Kein Lebenszeichen: Rollback", "Datenbanken und altes Paket zurückspielen, Grund anzeigen", "bad", "refresh", solid=True)
    c.arrow([(903, 304), (903, 362)], "addon")
    c.arrow([(850, 304), (850, 340), (470, 340), (470, 362)], "bad", dashed=True)
    c.group(20, 458, 1010, 86, "Im Paket", "ext", "Debian, <code>arm64</code> und <code>amd64</code>")
    for k, (t, s, i) in enumerate([("Node-Runtime", "feste Version, Herkunft geprüft", "box"), ("Core und Shell", "samt geteilten Modulen", "bolt"),
                                   ("Mitgelieferte Addons", "2 Ansichten, 3 Strategien", "addons"), ("Updater", "getrennt vom Core", "refresh")]):
        c.box(34 + k * 248, 484, 238, 48, t, s, "ext", i)
    for n, x, y in [(1, 534, 42), (2, 34, 304), (3, 510, 218), (4, 300, 362), (5, 20, 458)]:
        c.pin(n, x, y)
    return page(
        no, "B05 · Betrieb", "Update und Rollback",
        "Der Core darf sich nicht selbst ersetzen. Er meldet nur den Wunsch an; ein kleiner, getrennter Updater prüft, sichert und installiert. "
        "Startet die neue Version nicht, kommt die alte samt Daten zurück.",
        ["Mehr als diese Anforderung kann der Core nicht übergeben. Was installiert wird, entscheidet die Signatur.",
         "Der Updater verlässt sich nicht auf die Prüfung des Cores und prüft alles noch einmal.",
         "Die Sicherung läuft mit den Rechten des Dienstes, nicht als Root.",
         "Der Rollback klappt auch, wenn die neue Version das alte Programm schon ersetzt hat.",
         "Geräte-Addons sind nicht dabei. Sie kommen aus dem Marktplatz und haben eigene Versionen."],
        ["systemd", "Signatur", "ADR-024", "ADR-025"], c.html())


def repositories(no: int) -> str:
    c = Canvas()
    c.group(20, 14, 600, 396, "Repository <span style='text-transform:none'>voltgate</span>", "core", "Kern und Werkzeuge")
    c.box(34, 44, 572, 58, "<code>@voltgate/sdk</code>", "Schemas, Worker- und View-API, Test-Hilfen; hängt von keinem anderen Paket ab", "ext", "box", solid=True)
    pk = [("<code>core</code>", "der Dienst", "core", "bolt"), ("<code>shell</code>", "die Oberfläche", "shell", "monitor"), ("<code>@voltgate/ui</code>", "Bausteine, Farben", "shell", "layers"),
          ("<code>updater</code>", "Updates als Root", "market", "refresh"), ("<code>@voltgate/cli</code>", "bauen, prüfen, packen", "ext", "code"), ("<code>create-addon</code>", "Vorlagen", "ext", "plus")]
    for k, (t, s, kind, i) in enumerate(pk):
        c.box(34 + (k % 3) * 195, 132 + (k // 3) * 78, 182, 64, t, s, kind, i)
    for x in (125, 320, 515):
        c.arrow([(x, 102), (x, 132)], "ext")
    c.group(34, 294, 572, 102, "Addons, die zum Kern gehören", "addon")
    for k, (t, s, i) in enumerate([("Ansichten", "Übersicht, Historie", "tiles"), ("Strategien", "Preis, Batterie, Ladeplan", "sparkle"), ("Simulator", "nur Entwicklung, Tests", "gauge")]):
        c.box(46 + k * 186, 322, 176, 62, t, s, "addon", i)
    c.group(700, 14, 330, 178, "Repository <span style='text-transform:none'>voltgate-addons</span>", "addon", "")
    c.box(714, 44, 302, 62, "Geräte und Dienste", "Shelly, Tapo, go-e, LG ESS, Tibber, Forecast.Solar, Open-Meteo", "addon", "plug")
    c.box(714, 116, 302, 62, "Funktionen", "Benachrichtigungen, Umstieg von evcc", "addon", "bell")
    c.group(700, 232, 330, 178, "Repository <span style='text-transform:none'>voltgate-catalog</span>", "market", "")
    c.box(714, 262, 302, 62, "Einträge", "eine YAML-Datei je Addon", "market", "list")
    c.box(714, 334, 302, 62, "Prüfen und signieren", "automatisch, mit Freigabe von Hand", "market", "key")
    c.arrow([(620, 73), (700, 73)], "ext")
    c.label(660, 52, "SDK, CLI, UI")
    c.arrow([(660, 73), (660, 292), (700, 292)], "ext")
    c.label(660, 215, "SDK")
    c.arrow([(865, 192), (865, 232)], "addon")
    c.label(865, 212, "Einträge", "addon")
    for x, w, t, s, kind, i in [(20, 600, "GitHub-Release des Kerns", "Debian-Pakete mit signierter Beschreibung, Quelle für das Update", "core", "download"),
                                (700, 158, "Addon-Release", "ZIP je Version", "addon", "download"), (872, 158, "GitHub Pages", "signierter Index", "market", "globe")]:
        c.box(x, 472, w, 72, t, s, kind, i)
    c.arrow([(320, 410), (320, 472)], "core")
    c.arrow([(700, 150), (682, 150), (682, 440), (779, 440), (779, 472)], "addon")
    c.arrow([(951, 410), (951, 472)], "market")
    for n, x, y in [(1, 606, 44), (2, 606, 294), (3, 700, 14), (4, 700, 232), (5, 20, 472)]:
        c.pin(n, x, y)
    return page(
        no, "B06 · Betrieb", "Repositories und Pakete",
        "Der Quelltext liegt in drei öffentlichen Repositories. Die Richtung ist fest: Addons und Katalog bauen auf dem Kern auf, "
        "der Kern hängt nie von ihnen ab.",
        ["Alles, was mehrere Teile brauchen, steht genau einmal im SDK.",
         "Ansichten und Strategien sind eng an den Core gebunden und tragen dessen Version.",
         "Geräte ändern sich öfter als der Kern. Jedes Addon hat eigene Versionen und Release-Hinweise.",
         "Der Katalog enthält nur Verweise und Prüfsummen, keine Pakete.",
         "Von hier holt der Updater neue Versionen. Alle drei Repositories stehen unter Apache-2.0."],
        ["GitHub", "Pakete", "ADR-002", "ADR-006"], c.html())


# ---------------------------------------------------------------- Anhang
SOURCES = [
    ("Rolle, Repositories, Technik", "ADR-001 bis 006", "03, 17"), ("Laufzeit und Vertrauen der Addons", "ADR-007, 008", "08, 10, 11"),
    ("Capabilities und Gerätetypen", "ADR-009, <code>docs/capabilities.md</code>", "09"), ("Paket, Katalog-Index", "ADR-010, 011", "10, 11, 16"),
    ("Sprachen und Texte", "ADR-012, 032", "07"), ("Anlagenmodell", "ADR-013", "12"), ("Regelung und Sicherheit", "ADR-014 bis 016, 039", "13"),
    ("Speicher und Verlauf", "ADR-018, 019", "14"), ("Anmeldung, Rechte, Fehler", "ADR-020, 021, 023", "15"), ("Dienst, Update, Versionen", "ADR-024 bis 026", "16"),
    ("Oberfläche", "ADR-029 bis 031", "06"), ("Schichten und API", "ADR-005, 035", "04, 05"),
]
STATUS = [
    ("Plattform-API in der Beta-Phase", f"Die Version steht auf <code>{API_VERSION}</code>. Bis <code>1.0.0</code> kann sich der Vertrag mit jeder Beta ändern."),
    ("Pakete noch nicht auf npm", "SDK, CLI, UI und <code>create-addon</code> sind vorbereitet. Bis dahin nutzen Addon-Repositories lokal gepackte Archive."),
    ("Noch kein Sprachpaket", "Die Kategorie und eine Vorlage gibt es, einen Eintrag im Katalog noch nicht."),
    ("Bisher nur offizielle Addons", "Der Katalog enthält neun Addons der Stufe „Offiziell“. Die Stufe „Community“ ist vorgesehen."),
    ("Geplant", "Theming-Editor, weitere Ansichten und ein Docker-Image."),
]


def appendix(no: int) -> str:
    rows = "".join(f"<tr><td><b>{a}</b></td><td>{b}</td><td>{p}</td></tr>" for a, b, p in SOURCES)
    cards = "".join(f'<div class="sb-op"><span class="sb-op-n">{k + 1:02d}</span><div><h4>{t}</h4><p>{x}</p></div></div>' for k, (t, x) in enumerate(STATUS))
    return (
        f'<section class="sb-page sb-story ar" id="p{no}"><div class="sb-head sb-head-auto"><div class="sb-l"><span class="sb-eyebrow">Anhang · Quellen</span>'
        "<h1>Stand und Quellen</h1><p>Die Schaubilder vereinfachen. Verbindlich sind die Architekturentscheidungen in <code>ADR.md</code>; "
        f"Einzelheiten stehen in <code>docs/architecture.md</code> und <code>docs/addon-development.md</code>. Stand: {VERSION}, {STAND}.</p></div></div>"
        '<div class="ar-app"><div><span class="sb-lab">Wo steht mehr dazu?</span><table class="sb-map"><thead><tr><th>Thema</th><th>Quelle</th><th>Seite</th></tr></thead>'
        f'<tbody>{rows}</tbody></table></div><div><span class="sb-lab">Was ist noch in Arbeit?</span><div class="ar-cards">{cards}</div></div></div>{foot(no)}</section>'
    )


# ---------------------------------------------------------------- CSS und Ausgabe
CSS = """
.sb-story .sb-r{width:520px;padding:8px 14px 8px}
.sb-r .sb-lab{margin-bottom:4px}
.sb-r ol{gap:2.5px}
.sb-r li{line-height:1.32}
.ar-mid{width:262px!important}
.ar-part{display:flex;gap:11px;align-items:flex-start;border:1.2px solid;border-radius:12px;padding:17px 15px;margin-bottom:12px}
.ar-part div{display:flex;flex-direction:column}
.ar-part b{font-size:13px;line-height:1.3}
.ar-part small{font-size:10.8px;line-height:1.42;color:#374151;margin-top:2px}
.ar-hint{font-size:10.8px;line-height:1.5;color:#4b5563;margin-top:12px}
.ar-toc td{padding:11.2px 9px}
.sb-concept .sb-prs{gap:12px}.sb-concept .sb-pr{padding:17px 15px}.sb-concept .sb-pr p{font-size:11.6px}
.ar-toc td:last-child,.ar-toc th:last-child{width:60px;text-align:right}
.ar-svc{background:#fff;border:1.2px solid #b6d3f2;border-radius:10px;height:100%;padding:11px 11px;display:flex;flex-direction:column}
.ar-svc h4{display:flex;gap:7px;align-items:center;font-size:12.2px;font-weight:650;color:#111827;margin-bottom:7px;white-space:nowrap}
.ar-svc ul,.ar-type ul{list-style:none;display:flex;flex-direction:column;gap:5px}
.ar-svc li,.ar-type li{font-size:10.5px;line-height:1.35;color:#374151;padding-left:10px;position:relative}
.ar-svc li:before,.ar-type li:before{content:"";position:absolute;left:0;top:5px;width:4px;height:4px;border-radius:50%;background:#0b62c4}
.ar-type li:before{background:#1a7f37}
.ar-svc p{margin-top:auto;font-size:9.4px;line-height:1.5;color:#6b7280}
.ar-wire{height:204px;border:1.4px solid #d3c3f2;border-radius:11px;background:#fff;display:flex;overflow:hidden}
.ar-wside{width:34px;background:#efe9fb;padding:12px 9px;display:flex;flex-direction:column;gap:9px}
.ar-wside i{height:7px;border-radius:4px;background:#b99be9}
.ar-wmain{flex:1;padding:10px 11px;display:flex;flex-direction:column;gap:8px}
.ar-wmain b{font-size:12px;line-height:1.3;color:#7c4dd6}.ar-wmain.addon b{color:#1a7f37}
.ar-w{border-radius:7px;background:#f3f4f6;font-size:10px;color:#4b5563;display:flex;align-items:center;justify-content:center;text-align:center;line-height:1.5}
.ar-w.slot{border:1.5px dashed #1a7f37;background:#e3f3e7;color:#1a7f37;font-weight:600;font-size:11px}
.ar-wcap{font-size:10.6px;line-height:1.4;color:#374151;text-align:center;margin-top:7px}
.ar-type{height:100%;border:1.3px solid #a9d8b5;border-radius:12px;background:#fff;overflow:hidden}
.ar-type header{background:#1a7f37;color:#fff;display:flex;align-items:center;gap:10px;padding:11px 14px 11px 18px}
.ar-type header b{font-size:16px;font-weight:700}.ar-type header code{margin-left:auto;font-size:10.5px;opacity:.9}
.ar-type p{font-size:11px;line-height:1.48;color:#1f2933;padding:11px 14px 0;min-height:76px}
.ar-type h5{font-size:9.4px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#6b7280;padding:10px 14px 5px}
.ar-type ul{padding:0 14px}
.ar-chips{display:flex;flex-wrap:wrap;gap:5px;padding:0 14px}
.ar-chips span{font-size:10px;font-weight:600;background:#e3f3e7;color:#1a7f37;border-radius:999px;padding:2px 9px}
.ar-combo{height:100%;display:flex;align-items:center;gap:14px;background:#fff;border:1.2px solid #c5ccd4;border-radius:12px;padding:0 20px 0 24px;font-size:11.5px;color:#374151}
.ar-combo b{color:#111827;font-size:12.5px;margin-right:auto}
.ar-combo i{font-style:normal;font-weight:700;color:#1a7f37;margin-right:5px}
.ar-combo span{background:#f3f4f6;border-radius:999px;padding:4px 13px}
.ar-rpc{height:100%;background:#fff;border:1.2px solid #b6d3f2;border-radius:10px;padding:9px 13px}
.ar-rpc.addon{border-color:#a9d8b5}
.ar-rpc h5{font-size:11px;color:#0b62c4;margin-bottom:4px}.ar-rpc.addon h5{color:#1a7f37}
.ar-rpc ul{list-style:none}
.ar-rpc li{display:flex;justify-content:space-between;font-size:10.8px;line-height:1.4;padding:4px 0;border-top:1px solid #eef1f4;color:#374151}
.ar-rpc code{color:#111827;font-weight:600}
.ar-caps{width:100%;height:100%;border-collapse:separate;border-spacing:0;background:#fff;border:1.2px solid #c5ccd4;border-radius:12px;overflow:hidden;table-layout:fixed}
.ar-caps thead th{background:#e8f1fb;padding:9px 4px 7px;font-size:9.6px;color:#111827;text-align:center;font-weight:600;border-bottom:1px solid #b6d3f2}
.ar-caps thead th .ic{margin:0 auto 4px}
.ar-caps tr>th:first-child{width:236px;text-align:left;padding-left:18px;font-size:11px;font-weight:400;color:#4b5563}
.ar-caps thead tr>th:first-child{font-size:9.6px;letter-spacing:1.1px;text-transform:uppercase;font-weight:700}
.ar-caps tbody b{color:#111827;font-weight:650;font-size:12px;margin-right:4px}
.ar-caps tbody td,.ar-caps tbody th{border-bottom:1px solid #edf0f3;text-align:center}
.ar-caps td i{display:block;width:14px;height:14px;border-radius:50%;background:#1a7f37;margin:0 auto}
.ar-caps .use td,.ar-caps .use th{background:#f7f9fa;border-bottom:0;font-size:9.8px;line-height:1.35;color:#374151;padding:6px 5px}
.ar-acc{width:100%;height:100%;background:#fff;border:1.2px solid #c5ccd4;border-radius:12px;overflow:hidden;border-collapse:separate;border-spacing:0;font-size:11.2px}
.ar-acc th{padding:8px 14px;font-size:10px}.ar-acc td{padding:7px 14px}.ar-acc tr:last-child td{border-bottom:0}
.ar-app{display:flex;gap:30px}.ar-app>div:first-child{flex:1}.ar-app>div:last-child{width:440px}
.ar-app .sb-map td{padding:9px 9px}
.ar-cards{display:flex;flex-direction:column;gap:10px}
.ar-cards .sb-op{padding:13px 15px}.ar-cards .sb-op h4{font-size:13px}.ar-cards .sb-op p{font-size:11.2px}
"""

PAGES = [cover, overview, system_context, core_shell_addons, core_inside, shell_slots, addon_types, addon_runtime, capabilities,
         market_flow, market_install, site_model, control_cycle, data_flow, access, update_flow, repositories, appendix]


def main() -> None:
    pages = "".join(build(no) for no, build in enumerate(PAGES, 1))
    write(f'<!doctype html><html lang="de"><head><meta charset="utf-8"><title>voltgate · Architektur</title>'
          f"<style>:root{{--sb-acc:{ACCENT};--sb-pin:#e4572e}}{SB_CSS}{D_CSS}{CSS}</style></head><body>{pages}{SOLO_JS}</body></html>")


if __name__ == "__main__":
    main()
