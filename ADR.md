# Architectural Decision Records (ADR)

Dieses Dokument sammelt die geltenden Architekturentscheidungen von voltgate, geordnet von fundamental über fachlich bis Betrieb und UI. Es gilt für alle drei Repos (`voltgate`, `voltgate-addons`, `voltgate-catalog`); die beiden anderen verweisen hierher.

Quellenangaben der Form „Plan E‑N“ verweisen auf die nummerierten Entscheidungen des internen Implementierungsplans, aus dem viele ADRs stammen. Neue oder geänderte Entscheidungen kommen hierher.

**Status-Konvention:**

- _Akzeptiert_ – entschieden; Quelle bzw. Datum in Klammern.
- _Vorgeschlagen_ – neu und noch nicht bestätigt; gilt erst danach.
- _Ersetzt durch ADR-XXX_ – gilt nicht mehr, bleibt zur Nachvollziehbarkeit stehen.

ADRs werden nur nach Rückfrage geändert oder ergänzt. Umsetzungsnotizen (nur Fakten, keine neuen Entscheidungen) dürfen ergänzt werden.

---

## ADR-001: Rolle und Scope

**Status:** Akzeptiert (Plan E1, E2, ergänzt am 2026-12-18 und 2026-12-20)
**Datum:** 2026-12-13

**Kontext:**
voltgate steuert auf einem Raspberry Pi 5 in einem Haushalt PV-Anlage, Hausbatterie, Wallbox und schaltbare Steckdosen. Das Projekt wird als Open Source veröffentlicht; andere Nutzer haben andere Geräte.

**Entscheidung:**

- Der Core bringt nur den Grundumfang: Geräteabstraktion, Anlagenbaum, Regelzyklus mit PV-Überschuss, Sicherheitsverhalten, versionierte API und Addon-Laufzeit. Hersteller, Funktionen, Views und Sprachen kommen als Addons.
- Ein Haushalt, mehrere Benutzer mit den Rollen Admin und User; Anonym = Lesen ohne Anmeldung (→ ADR-020). Keine Mandanten, kein Cloud-Dienst des Projekts (2026-12-18).
- `CLAUDE.md`, ADRs und Doku stehen für sich: Sie verweisen nur auf Dateien in den drei Repos und setzen kein Wissen über andere Projekte voraus.

Die drei Repos, ihre CI und die Releases liegen öffentlich auf GitHub (`github.com/voltgate`). Noch nicht umgesetzt sind Theming-Editor, weitere Views, Docker-Image, die Pakete auf npm und die Plattform-API `1.0.0` – das folgt in Plan 3.

**Konsequenzen:**

- Ein bestehendes Energiemanagement wird im Schattenbetrieb abgelöst; der Core enthält keinen Code für ein bestimmtes Fremdsystem (→ ADR-018).

---

## ADR-002: Drei Repositories und Abhängigkeitsrichtung

**Status:** Akzeptiert (Plan E16, E25)
**Datum:** 2026-12-16

**Kontext:**
Hersteller-Addons haben einen eigenen Lebenszyklus und ändern sich öfter als der Core. Im gemeinsamen Repo hingen sie am SDK-Stand des Repos, niemand prüfte `engines.voltgate`, und ihre GitHub-Releases hätten neben den Core-Releases gelegen, deren Self-Update `releases/latest` liest.

**Entscheidung:**
Drei Repos als Geschwisterordner:

| Repo               | Inhalt                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `voltgate`         | Core, SDK, CLI, `create-addon`, UI, Shell, Updater, Paket; Addons, die an den Core gebunden sind (`view-*`, `strategy-*`, `simulator`, Testfixture `hello-worker`) |
| `voltgate-addons`  | Hersteller- und Dienst-Addons, je mit eigener Version und `RELEASES.md`                                                                                            |
| `voltgate-catalog` | YAML je Addon, Prüfung, signierter Index                                                                                                                           |

- **Das Core-Repo hängt nie am Addons-Repo.** `voltgate-addons` baut und testet nur gegen gepackte bzw. veröffentlichte Pakete (`@voltgate/sdk`, `@voltgate/cli`, `@voltgate/ui`), bis Plan 3 als Tarballs in `vendor/`.
- Ein Repo je Addon wäre für ein Ein-Personen-Projekt zu viel Pflege. Ein einzelnes Addon kann später trotzdem umziehen (der Katalog nimmt jede URL).

**Konsequenzen:**

- Eine API-Änderung für ein Geräte-Addon sind zwei Schritte: im Core-Repo ändern und packen, dann im Addons-Repo mit `npm run sdk:pack` übernehmen und `engines.voltgate` anheben.
- Die Konventionen gelten in allen drei Repos gleich (→ ADR-027).
- Der Core hat keine E2E-Abdeckung mit echten Geräte-Addons; Inbox und Regelung decken `hello-worker` und der Simulator ab.

---

## ADR-003: Stack

**Status:** Akzeptiert (Plan E3)
**Datum:** 2026-12-13

**Entscheidung:**
TypeScript ~6.0 auf Node 26 LTS, Fastify 5 mit TypeBox-Type-Provider, `typebox` 1.x (JSON Schema 2020-12), `@fastify/swagger` (OpenAPI 3.2), `@fastify/websocket`, `node:sqlite`, Lit 3, uPlot, Vite (Shell), esbuild (CLI), Vitest, Playwright, ESLint, Prettier.

- Eine Sprache für Core, Addons und UI senkt die Hürde für Beiträge.
- Kein ORM und kein natives Modul (→ ADR-019): Das Paket bleibt unabhängig von der Architektur.
- Bun und Deno scheiden aus, weil sie keinen LTS-Kanal haben.

**Konsequenzen:**

- Protokolle, für die es nur Bibliotheken in anderen Sprachen gibt (z. B. EEBus), kommen als Addons mit `runtime: "process"` (→ ADR-007).
- Neue Laufzeit-Abhängigkeiten nur unter freizügiger Lizenz und mit Eintrag in `THIRD_PARTY_NOTICES.md` (→ ADR-004).

---

## ADR-004: Lizenz und Beiträge

**Status:** Akzeptiert (2026-12-16)
**Datum:** 2026-12-16

**Entscheidung:**

- Lizenz Apache-2.0 für alle drei Repos. MIT und eine Doppellizenz wurden geprüft und verworfen.
- Beiträge mit DCO (`Signed-off-by`), geprüft in Pull Requests von `.github/workflows/dco.yml` (gleiche Datei in allen drei Repos). Kein CLA.
- Fremder Code nur unter freizügigen Lizenzen und mit Eintrag in `THIRD_PARTY_NOTICES.md`; gebündelte npm-Pakete eines Addons listet `voltgate-addon build` in dessen `dist/THIRD_PARTY_NOTICES.md`.
- Der Vorlagen-Code von `create-addon` steht unter MIT-0 (`templates/LICENSE`), damit erzeugte Addons frei lizenziert werden können; das neue Projekt bekommt Apache-2.0 als Vorschlag.

**Konsequenzen:**

- Treiber, deren Vorlage nicht freizügig lizenziert ist, werden nach Herstellerdoku neu geschrieben (Beispiel go-e, Plan E17).

---

## ADR-005: Versionierte Plattform-API, Schemas als einzige Quelle

**Status:** Akzeptiert (Plan E11)
**Datum:** 2026-12-13

**Kontext:**
Addons und Dritte brauchen eine Zusage, welche Plattform-Version sie mindestens voraussetzen und wie lange eine Version unterstützt wird. Eine ganzzahlige API-Version kann keine Mindestversion ausdrücken.

**Entscheidung:**

- Eine Plattform-API-Version nach Semver (`PLATFORM_API_VERSION`); Manifeste geben über `engines.voltgate` einen Bereich an. Bis Plan 3 gilt `1.0.0-beta.N`, danach `1.0.0`; eine Major-Version wird 12 Monate parallel unterstützt.
- TypeBox ist die einzige Quelle für Laufzeitvalidierung, OpenAPI 3.2, AsyncAPI 3, RPC-Referenz und SDK-Typen.
- Zur API gehören REST `/api/v1`, WebSocket, das Addon-RPC, Manifest und Settings-Schema, der Strategie-Vertrag, die Import Map (`lit@3`, `@voltgate/ui`, `@voltgate/sdk/view`), die öffentlichen Typen des SDK und die Fehlercodes (→ ADR-021).

**Konsequenzen:**

- `npm run api:check` vergleicht mit den Snapshots in `api/`; jede Änderung wird bewusst mit `npm run api:update` bestätigt, das `beta.N` erhöht.
- `voltgate-addon validate` lehnt ein Addon ab, dessen `engines.voltgate` die API-Version des SDK nicht enthält.
- Die Referenz in `docs/addon-development.md` wird aus denselben Schemas erzeugt (`npm run docs`).

---

## ADR-006: Gemeinsamer Code genau einmal

**Status:** Akzeptiert (Plan, Abschnitt „Abstractions and Code Reuse“, ergänzt am 2026-12-29)
**Datum:** 2026-12-13

**Entscheidung:**
Code, den Core, Shell, CLI und Katalog-Skripte gemeinsam brauchen, liegt genau einmal in `@voltgate/sdk/internal` (ohne Node und DOM), der Node-Teil in `@voltgate/sdk/internal/node`. Beispiele: `HttpError`, `semver`, `i18n`, `logfmt`, `minisign`, `catalogExcerpt`, Formate der Plattform-Dateien.

Code, den nur Shell und Views teilen, liegt in `@voltgate/sdk/view` (Logik) bzw. `@voltgate/ui` (Elemente). Reine Funktionen, die auch Core oder Worker brauchen, liegen direkt unter `packages/sdk/src/` (z. B. `slots.ts`, `time.ts`) und werden über jeden Einstieg exportiert, der sie braucht.

Fachregeln des Core (Einschaltschwelle, Defaults der Speicher, Qualitätsregel für Summen) bilden Shell und Views nicht nach. Sie kommen über die API oder als reine Funktion aus dem SDK, die auch der Core nutzt.

**Konsequenzen:**

- `internal` ist keine API für Addons; Addons nutzen nur `worker`, `view`, `schema` und `testing`, `voltgate-addons` nutzt `internal` nur in `scripts/`.
- Neuer gemeinsamer Code kommt hierher statt in eine Kopie, auch wenn die zweite Stelle in einem anderen Repo liegt.
- Test-Helfer, die beide Addon-Repos brauchen, liegen in `@voltgate/sdk/testing` (z. B. `startVoltgateWithAddon`, `voltgateApi`).
- Was `@voltgate/sdk/view` exportiert, ist öffentliche API (→ ADR-005). Nutzen es nur Core, Shell oder SDK selbst, bleibt es in `internal`.

---

## ADR-007: Addon-Laufzeit in Worker-Threads, ohne Sandbox

**Status:** Akzeptiert (Plan E4)
**Datum:** 2026-12-13

**Kontext:**
Ein blockiertes oder abgestürztes Addon darf die Regelung nicht anhalten.

**Entscheidung:**

- Pro Addon ein Worker-Thread mit `resourceLimits`, angebunden über typisiertes RPC (MessagePort), mit Heartbeat-Watchdog und Neustart mit Backoff. Optional `runtime: "process"` für Sidecars über stdio.
- Addons erreichen den Core nur über Nachrichten. Sie sehen keine Datenbank, nur KV-Speicher, Secrets und ihr `dataDir`.
- **Es gibt keine Sandbox.** Ein Addon hat vollen Zugriff auf Netz und Dateisystem des Dienst-Users. Schutz vor bösartigem Code leistet nur das Vertrauensmodell (→ ADR-008).
- Timeouts der Ausfall-Erkennung laufen über `realFloor`: im Zeitraffer mindestens 1 s echte Zeit.

**Konsequenzen:**

- Geräte eines hängenden Addons werden `unreachable` und bekommen keine Befehle.
- Das RPC-Protokoll ist versionierte API (→ ADR-005).

---

## ADR-008: Vertrauensmodell und Marketplace

**Status:** Akzeptiert (Plan E14, E21, ergänzt am 2026-12-18)
**Datum:** 2026-12-13

**Entscheidung:**

- Kataloge sind signierte Indizes (`index.json` + `.minisig`, minisign-Format `ED`: Ed25519 über BLAKE2b-512), geprüft durch einen eigenen Verifier mit `node:crypto`. Das Legacy-Format `Ed` und fremde Key-IDs werden abgelehnt.
- Der signierte Index enthält den sha256 jedes Pakets; Autoren brauchen keine eigenen Schlüssel.
- Stufen `official`, `community`, `third-party`, `local`; Kanäle `stable` und `beta` (`beta` nur für das gewählte Addon, nicht für Abhängigkeiten).
- Weitere Kataloge fügt der Admin mit URL und eigenem Public Key hinzu. Ein Katalog ohne Public Key gilt als „nicht eingerichtet“ und erzeugt keine Fehlermeldung.
- Installation nach Plan: erst alles laden und prüfen (sha256, Id und Version, `engines.voltgate`, Abhängigkeiten), dann installieren; scheitert ein Schritt, werden frisch installierte Addons wieder entfernt. Downgrades und Updates, die installierte Addons brechen, lehnt der Core ab.
- Berechtigungen im Manifest dienen der Transparenz. `permissions.history: "write"` und `permissions.upload` verlangen beim Aktivieren eine Bestätigung (außer beim automatischen Aktivieren beim ersten Gerät).
- `permissions.location: "read"` (ergänzt am 2026-12-18) wird durchgesetzt, ohne Bestätigung: Ohne die Berechtigung liefert `core.location` `{lat: null, lon: null, timezone}`, die Zeitzone bekommt jedes Addon. Die Zusage gilt für Worker und Prozess. Views laufen im Origin der Shell mit der Sitzung des Benutzers und sehen, was diese sieht; in einer Admin-Sitzung kann eine View die Systemeinstellungen samt Koordinaten lesen. Installationsdialog und Addon-Seite zeigen „Standort des Hauses lesen“. Beim Installieren aus einem Katalog vergleicht der Core die Berechtigungen im Paket mit dem Auszug im Index und bricht bei einer Abweichung mit `package-mismatch` ab, damit ein Katalog keine Berechtigung verschweigen kann.

**Konsequenzen:**

- Die Public Keys stehen an einer Stelle im Core (`OFFICIAL_CATALOG_KEY`, `OFFICIAL_RELEASE_KEY` in `project.ts`).
- Signiert wird in der Katalog-CI über die GitHub-Environment `signing` mit manueller Freigabe. Der private Schlüssel liegt nie in einem Repo; committet sind nur Test-Schlüssel unter `*/fixtures/`.

---

## ADR-009: Geräteabstraktion über versionierte Capabilities

**Status:** Akzeptiert (Plan E5, ergänzt am 2026-12-18, 2026-12-22 und 2026-12-28)
**Datum:** 2026-12-13

**Entscheidung:**

- Regelung und Views programmieren gegen versionierte Capabilities (`meter.power@1`, `switch@1`, `charger@1`, `charger.phases@1`, `battery@1`, `battery.control@1`, `tariff.prices@1`, `forecast.pv@1`), nicht gegen Hersteller.
- Datenpunkte tragen Typ, Einheit, Zeitstempel und Qualität (`good`, `stale`, `error`). Befehl und Zustand sind getrennt; ein Befehl gilt erst als bestätigt, wenn das Gerät den neuen Zustand meldet.
- Addons dürfen eigene Capabilities unter ihrem Namensraum hinzufügen (`<addon-id>.<name>@<n>`).
- `weather@1` (ergänzt am 2026-12-18): Wetter am Standort mit `temperature`, `cloudCover`, `isDay` und einer herstellerneutralen Liste von Wetterlagen (`condition` aus `WEATHER_CONDITIONS`). Die Quelle steht in den Daten (`source`, `sourceUrl`, beide optional), damit Views Quellenangaben wie nach CC BY 4.0 erfüllen, ohne den Anbieter zu kennen. Ein unbekannter Code der Quelle lässt `condition` weg. `weather@1` gilt für die ganze Anlage (`SITE_WIDE_CAPABILITIES`); daraus entsteht ein Dienst-Gerät.
- Erkennung beim Test (ergänzt am 2026-12-18, Plan T5): `devices[].provides` im Manifest nennt, was ein Gerät des Typs **höchstens** kann. Was eine Verbindung wirklich kann, meldet der Verbindungstest (`TestResult.provides`, Teilmenge des Typs, nicht leer; dazu `model`, höchstens 80 Zeichen). Der Core prüft das Ergebnis gegen das Manifest, speichert die Liste je Verbindung und übergibt die wirksamen Capabilities (gespeichert ∩ Typ, ohne Erkennung die des Typs) dem Worker bei `device.configure` (`ctx.provides`). Eine Meldung zur Laufzeit ändert sie nicht.
- Kennung (ergänzt am 2026-12-22): Der Verbindungstest kann eine feste Kennung des Geräts melden (`TestResult.identity`, z. B. MAC oder Seriennummer); der Core speichert sie als bestätigt. Zur Laufzeit meldet der Worker die Kennung (`ctx.identity`). Ohne gespeicherte Kennung übernimmt der Core die erste Meldung als vorläufig, bis ein Test sie bestätigt. Weicht die gemeldete Kennung ab, gilt das Gerät als Fehler, seine Datenpunkte bekommen Qualität `error`, Befehle enden mit 409 `device-identity-mismatch`. Auch Schreibvorgänge des Addons ohne Befehl des Core setzen die passende Kennung voraus.

**Konsequenzen:**

- Eine inkompatible Änderung an einer Capability ist eine neue Version (`@2`), nicht eine Änderung von `@1`.
- Was voltgate an einer Verbindung schaltet oder misst, ändert sich nur durch eine Aktion des Admins (Anlegen oder neuer Test unter „Verbindung bearbeiten“), nie durch das Gerät selbst. Nimmt ein Addon-Update eine Capability aus dem Typ, entfällt sie auch an gespeicherten Verbindungen.
- Referenz: `docs/capabilities.md`.

---

## ADR-010: Herstellerneutrales Paket, Geräte-Addons aus dem Marketplace

**Status:** Akzeptiert (Plan E21, ergänzt am 2026-12-17 und 2026-12-18)
**Datum:** 2026-12-16

**Entscheidung:**

- Das .deb bringt nur herstellerneutrale Addons mit: die zwei Pflicht-Views `view-overview` und `view-history` (aktiv) und die drei Strategien (installiert, inaktiv), festgelegt in `BUNDLED` in `packages/core/build.mjs`. `view-site` und `view-consumers` entfallen (Plan T2, 2026-12-18): Haus, Geräteliste und Gerätedetail sind Seiten der Shell; der Core entfernt die beiden beim Start (Quelle `bundled`) bzw. deaktiviert sie (`RETIRED_ADDONS`).
- `view-overview` und `view-history` sind Pflicht: Sie lassen sich weder deaktivieren noch entfernen (409 `addon-required`); der Core aktiviert sie beim Start, falls sie deaktiviert sind. `AddonInfo.required` zeigt das an.
- Geräte- und Dienst-Addons gibt es über den Marketplace oder als ZIP; der Simulator ist nur für Entwicklung und Tests.
- Ein Build des Cores, der ZIPs aus dem Addons-Repo holt, ist verworfen (→ ADR-002).
- Mitgelieferte Addons tragen die Version des Cores; `packages/core/build.mjs` setzt sie beim Bauen ins Manifest (ergänzt am 2026-12-18). Ein Addon mit Quelle `bundled` folgt bei jedem Start einer abweichenden Version des Pakets, auch zurück; ein Addon aus Katalog, Upload oder Ordner ersetzt nur eine neuere Version. Grund: Bis 0.10.0 stand im Manifest immer `1.0.0`, und ein Update installierte nur höhere Versionen; die Dateien unter `/addons/<id>/<version>/` sind unveränderlich gecacht, also muss sich die Version mit dem Inhalt ändern.

**Konsequenzen:**

- Bestehende Installationen behalten früher mitgelieferte Addons (Quelle `bundled`) und bekommen Updates aus dem Katalog.
- Jedes Core-Update installiert die mitgelieferten Addons neu; Zustand, Settings und KV bleiben.
- Damit Nutzer Geräte-Addons finden, bieten Dialog und Inbox Katalog-Addons an (→ ADR-011).

---

## ADR-011: Gerätetypen im Katalog-Index, Index vorwärtskompatibel

**Status:** Akzeptiert (Plan E22–E24, ergänzt am 2026-12-18, 2026-12-19)
**Datum:** 2026-12-16

**Entscheidung:**

- Der Manifest-Auszug im Index enthält `devices` (Typ, Name, Beschreibung, `recommended`, `provides`), `discovery.mdns` und die Texte der Gerätetypen in de/en. Er entsteht genau einmal in `catalogExcerpt` (→ ADR-006).
- **Alle Objekte des Index bleiben offen** (kein `additionalProperties: false`, kein `Type.Pick` aus strengeren Typen), neue Felder sind optional. So lesen ältere Cores neue Indizes und neue Cores alte.
- Der Dialog „Gerät hinzufügen“ zeigt „Installiert“ und „Im Marketplace“ über getrennte Routen, damit ein langsamer Katalog die Geräteseite nicht aufhält.
- Die Discovery sucht auch nach den mDNS-Typen aus dem Katalog-Cache und aus inaktiven Addons und macht daraus Vorschläge (`install` bzw. `enable`).
- Neue Berechtigungen (ergänzt am 2026-12-18): `manifest.permissions` im Auszug ist geschlossen und enthält nur die Felder von Core 0.8.0 (`network`, `history`, `upload`), weil ältere Cores sonst den ganzen Katalog als `catalog-invalid` abweisen. Jede neuere Berechtigung, ab `location`, steht unter `manifest.extraPermissions` (offenes Objekt). `catalogExcerpt` teilt auf, `permissionsOf` (`@voltgate/sdk/internal`) führt für Dialog, Plan und Bestätigung zusammen.
- Angaben zum Release (ergänzt am 2026-12-18): Der Eintrag bekommt optional `added` (Tag der Aufnahme), jedes Release optional `published` (Tag) und `notes` (Klartext, höchstens 4000 Zeichen). `voltgate-addon pack` und `release` lesen beide aus dem Abschnitt der Version in `RELEASES.md` (`releaseNotes`/`releaseDate` in `@voltgate/sdk/internal`); `added` schreibt nur `release` beim ersten Eintrag, ein vorhandenes bleibt. Der Core zeigt ein Addon als „neu“, solange `added` höchstens 30 Tage vor dem früheren von `generated` und der aktuellen Zeit liegt, und gibt `notes` als `AddonInfo.updateNotes` zum Update weiter. „Neu im Katalog“ bleibt so getrennt von „neue Version“.
- Erkennung und Zusammenlegen (ergänzt am 2026-12-18, Plan T5): `devices[].provides` im Auszug bedeutet „kann höchstens“, wie im Manifest (→ ADR-009); der Marketplace zeigt es so. `devices[].replaces` steht nicht im Auszug, weil nur der Core beim Installieren damit arbeitet; das Index-Schema bleibt unverändert.
- mDNS-Typen (ergänzt am 2026-12-19): Das Manifest erlaubt Typen mit Unterstrich und Großbuchstaben (z. B. `_go-e_go-eCharger._tcp`). Im Auszug behält `discovery.mdns` das bisherige Muster (`^_[a-z0-9-]{1,40}\._(tcp|udp)$`), weil Cores bis 0.10 sonst den ganzen Index abweisen; alle übrigen Typen stehen unter `discovery.extraMdns` (optional). `catalogExcerpt` teilt über `splitMdnsTypes` auf, die Discovery führt beide Listen zusammen. Typen werden ohne Groß- und Kleinschreibung verglichen; `discover.identify` bekommt den kleingeschriebenen Typ.

**Konsequenzen:**

- Jede Erweiterung des Index muss mit einem Core ohne diese Felder getestet werden.
- Dazu wird vor einer Änderung das Index-Schema der ausgelieferten Version als JSON eingefroren (`packages/sdk/test/fixtures/catalog-index-<version>.schema.json`, nie mehr geändert); ein Test validiert einen Index mit den neuen Feldern dagegen.

---

## ADR-012: i18n über Schlüssel und Sprachpakete

**Status:** Akzeptiert (Plan E10)
**Datum:** 2026-12-13

**Entscheidung:**

- Sichtbare Texte gibt es nur als Schlüssel in Namensräumen (`core.*`, `shell.*`, `<addon-id>.*`), auch für Manifest-Namen, Settings-Labels, Begründungen der Regelung und Fehler (→ ADR-021).
- Addons liefern `i18n/de.json` und `i18n/en.json`; weitere Sprachen kommen als Addons vom Typ `locale`.
- Fallback: Benutzersprache → Englisch → Schlüssel.

**Konsequenzen:**

- Texte stehen nie als Objekt je Sprache (`{de, en}`) in Manifest oder Code; Sprachen lassen sich über den Marketplace nachladen.

---

## ADR-013: Anlagenmodell aus Geräten abgeleitet, konfiguriert nur über die UI

**Status:** Akzeptiert (Plan E6, neu gefasst am 2026-12-18 mit Teilplan T2 „Haus und Geräte“, ergänzt mit Teilplan T5)
**Datum:** 2026-12-13

**Entscheidung:**

- Eine Verbindung (`device`, Instanz eines Gerätetyps eines Addons) trägt ein oder mehrere Geräte (`asset`). Ein Gerät hat Name, Symbol, Funktion (`grid`, `producer`, `storage`, `consumer`, `measurement`, `service`), Raum, Stromkreis und „Schalten erlauben“. Jede Capability einer Verbindung gehört höchstens einem Gerät.
- Etagen, Räume, Stromkreise (Elternkreis, Grenzen, optional ein Messpunkt als Zähler) und die Netzgrenzen gehören zum Haus.
- Der Anlagenbaum mit den Knotentypen `grid` (Wurzel), `producer`, `storage`, `consumer`, `measurement` und `circuit` wird aus Geräten, Stromkreisen und Netzgrenzen abgeleitet und ist nur lesbar. Knoten-IDs sind die IDs der Geräte bzw. Stromkreise (ein Namensraum); ohne Netz-Gerät heißt die Wurzel `grid`.
- Konfiguriert wird nur über die UI, gespeichert in SQLite, mit Export und Import als Datei. Eine YAML-Datei gibt es nicht.
- Eine Verbindung trägt die beim Test erkannten Capabilities und das Modell (ergänzt am 2026-12-18, Plan T5; Spalten `devices.provides` und `devices.model`, `NULL` = unbekannt). Baum, Belegung, Funktionen, „Schalten erlauben“, Freigaben, Datenpunkte, Befehle und Dienst-Geräte nutzen nur die wirksamen Capabilities der Verbindung (→ ADR-009). Das Modell ist Inhalt vom Gerät und wird nur als Text angezeigt.
- Typ wechseln nur über `replaces` (ergänzt am 2026-12-18, Plan T5): Der Typ einer Verbindung ändert sich nur, wenn ein Typ desselben Addons ihn in `devices[].replaces` ersetzt. Der Core schreibt dann beim Installieren oder Update (vor dem Start des Workers) und bei jedem Start alle Verbindungen des alten Typs in einer Transaktion um: neuer Typ, gespeicherte Config mit den Werten des Eintrags, `provides` des Eintrags. Kennung, Geräte, Erlaubnis, Modus, Freigaben und Strategie-Ziele bleiben. Ein ersetzter Typ lässt sich nicht mehr anlegen; einen Wechsel des Typs über die API gibt es nicht.

**Konsequenzen:**

- Energiefluss und Regelung lesen denselben abgeleiteten Baum; Circuit-Grenzen gelten entlang des Pfads.
- Ein Gerätetyp kann eine Produktfamilie abdecken (z. B. Shelly-Steckdosen, -Relais und -Zähler); Geräteliste und Detail zeigen das Modell statt des Typnamens.
- Eine gemeinsame Prioritätsliste für alle Verbraucher.
- Ein Gerät mit mehreren Funktionen (z. B. LG ESS mit PV und Speicher) sind zwei Geräte an einer Verbindung.
- Bestehende Bäume wandelt die Migration 007 um (→ ADR-019); `PUT /api/v1/site` entfällt.
- Die Auslastung je Grenze (Netzanschluss und Stromkreise) meldet die Regelung je Zyklus in `ControlSummary.limits` (WS `control`), samt der Angabe, ob die Grenze gekürzt hat.

---

## ADR-014: Regelung im Core, Strategien als Addons

**Status:** Akzeptiert (Plan E7, ergänzt am 2026-12-22)
**Datum:** 2026-12-13

**Entscheidung:**

- Der Core übernimmt Zyklus (Standard 10 s), Prozessabbild, Modi Aus/Smart/An, Überschuss-Verteilung, Circuit- und Phasengrenzen, Sicherheitsverhalten, `dry-run`, Handschaltung und Entscheidungs-Log (24 h).
- Strategien sind Funktions-Addons. Sie liefern Vorgaben (`force-on`, `force-off`, `min-power`, Batteriemodus) mit Begründung und Gültigkeit; `strategy.evaluate` läuft parallel mit Timeout 2 s auf einem schreibgeschützten Abbild. Bei Konflikten gewinnt die Reihenfolge `control.strategyOrder`.
- Vorgaben gelten nur im Modus Smart; An und Aus gehen immer vor.
- Schutzzeiten (ergänzt am 2026-12-22): Vorgaben beachten die Mindestlaufzeit und die Sperrzeit des Verbrauchers (`minRuntime`, `minOffTime`); nur die Modi An/Aus des Nutzers und der sichere Zustand gehen darüber hinweg.

**Konsequenzen:**

- Der Core kann ohne Addons reines PV-Überschussladen.
- Jede Entscheidung trägt eine Begründung als i18n-Schlüssel mit Parametern.
- Fällt eine Strategie aus, fehlen nur ihre Vorgaben.

---

## ADR-015: Sicherheitsverhalten der Regelung

**Status:** Akzeptiert (Plan E18, ergänzt am 2026-12-18, 2026-12-22, 2026-12-26, 2026-12-28, 2026-12-31 und 2027-01-01)
**Datum:** 2026-12-13

**Kontext:**
Grundsatz: Im Zweifel nicht aus dem Netz laden, aber nichts abschalten, was der Nutzer ausdrücklich eingeschaltet hat.

**Entscheidung:**

- Fehlende Werte (ergänzt am 2026-12-26): Bis `holdAfterStale` (Standard 60 s, höchstens 3600 s) nach dem letzten `good`-Netzwert gilt der letzte Zustand, danach der sichere Zustand pro Verbraucher (`off`, `on` oder `hold`, Standard `off`; Wallbox nur `off` = Pause und `hold`). Auch dann gelten die Grenzen gemessener Stromkreise für alle eingeschalteten Verbraucher. Der Modus „An“ bleibt sonst, die Batterie läuft normal.
- Eingänge (ergänzt am 2026-12-22): Als guter Netzwert gilt ein Wert mit Qualität `good`, der höchstens 30 s alt ist, unabhängig von `staleAfter` des Addons; danach gilt das Halten bis `holdAfterStale` und der sichere Zustand. Leistung und Ladestand von Speichern nutzt die Regelung nur mit Qualität `good`, sonst bis 60 s den letzten Wert (nur Entladung zählt). Haben ein Stromkreis mit Grenze oder ein Speicher keine gültige Messung, schaltet die Regelung nichts ein, das davon abhängt, auch nicht im Modus „An“ oder im sicheren Zustand `on`; Laufendes bleibt an, eine Wallbox erhöht ihren Strom nicht.
- Rückkehr der Speicher (ergänzt am 2026-12-22): Speicher mit `battery.control@1`, die keine aktive Strategie führt (Addon oder Ziel abgeschaltet, Ziel gelöscht, Addon entfernt), setzt die Regelung im laufenden Betrieb auf `normal`, bis das Gerät `normal` meldet; nach einem fehlgeschlagenen Befehl frühestens nach 60 s erneut. Das gilt auch ohne Netzanschluss im Baum und in der Startphase; ohne Netzanschluss und im sicheren Zustand gehen auch geführte Speicher auf `normal`. Ein Befehl von Hand (`setMode` über die API) hält ohne führende Strategie damit nur bis zum nächsten Zyklus. Beim Wechsel in den Schattenbetrieb geht jeder Speicher einmal auf `normal`. Ein geführter Speicher ohne Vorgabe wechselt erst nach 60 s auf `normal`. Beim geordneten Beenden des Core gehen Speicher außerhalb des Schattenbetriebs auf `normal` (Wartezeit bis 15 s); Wallboxen und Schalter bleiben, wie sie sind. Nach einem Absturz oder einem Beenden ohne Neustart gilt am Gerät der letzte Zustand. Geräte-Addons melden `battery.control@1/mode` aus dem Zustand des Geräts, nicht aus eigenem Speicher; `normal` und `hold` laden nicht aus dem Netz (Ausnahme: ein kurzer, vom Hersteller bedingter Weckvorgang, den das Addon nennt).
- Schutz der Geräte (ergänzt am 2026-12-22): Phasenwechsel der Wallbox nur stromlos: Pause, warten bis Status ≠ `charging` und Leistung < 100 W (höchstens 30 s, sonst kein Wechsel und 5 min Sperre), umschalten, 10 s Pause; Strom und Freigabe entscheidet der nächste Zyklus. Die API lehnt `setPhases` bei laufender Ladung mit 409 `charger-busy` ab. Der Strom einer Wallbox steigt nach Überschuss höchstens alle 30 s; bei einer Grenzverletzung sinkt er sofort, sonst siehe „Speicher und Wallbox“. Bei „ignorieren“ schaltet die Regelung je Verbraucher höchstens einmal in 10 min zurück, danach gilt „Modus mit Ablauf“; nicht erreichbare Verbraucher schaltet sie nie zurück. Antwortet unter der Adresse einer Verbindung ein Gerät mit anderer Kennung, sendet der Core keine Befehle (→ ADR-009). Mindestlaufzeit und Sperrzeit eines Verbrauchers wirken für Entscheidungen der Regelung (auch Vorgaben) mindestens 60 s, die Verzögerung automatischer Phasenwechsel ebenso; Modi An/Aus, sicherer Zustand, Stromkreisgrenzen und Rückschaltungen bei „ignorieren“ gehen darüber hinweg. Die Zeitpunkte der letzten Wechsel überstehen einen Neustart (höchstens bis jetzt); ohne gespeicherten Zeitpunkt gilt der Verbraucher als aus seit dem Start.
- Grenzen (ergänzt am 2026-12-26 und 2026-12-31): Schaltet die Regelung einen Verbraucher wegen einer Stromkreisgrenze aus, schaltet sie ihn frühestens nach 5 min bzw. `minOffTime` wieder ein, auch im Modus „An“ und über einen Neustart hinweg. Die eigene Last eines laufenden Verbrauchers zählt für die Grenze genau einmal, ohne gültige Messung mit seinem Bedarf. Ohne Phasenströme zählen am Netzanschluss eine dreiphasig ladende Wallbox und ein dreiphasig angeschlossener Speicher, der lädt, auf drei Phasen, alles Übrige auf einer; vom Speicher zählt nur die Ladeleistung, die weder PV noch andere Speicher decken (ergänzt am 2027-01-01). Die Phasen eines Speichers nennt das Feld am Speicher, sonst das Gerät, sonst gilt eine Phase. Reicht der Spielraum eines gemessenen Kreises nicht für `minCurrent`, pausiert die Wallbox; ohne Messung lädt sie höchstens mit `minCurrent` weiter. Liegt `maxPower` unter ihrer kleinsten Ladeleistung, lädt sie nicht. Eine erreichbare Wallbox ohne Auto oder mit vollem Auto belegt an den Grenzen nichts, auch wenn sie freigegeben ist; nur ihre gemessene Last zählt. Will ein Auto laden, greift die Grenze ab dem nächsten Zyklus, bis dahin kann die Wallbox mit ihrem eingestellten Strom laden. Ein Schaltgerät mit unbekanntem Bedarf bleibt aus, solange die Grenze schon ohne das Gerät überschritten ist.
- Speicher und Wallbox (ergänzt am 2026-12-28): Ein Speicher bekommt höchstens alle 60 s einen neuen Modus. Sofort gehen das Ende von `charge` und die Rückkehr auf `normal` im sicheren Zustand, ohne Netzanschluss, beim Wechsel in den Schattenbetrieb und beim Beenden. Automatisch auf drei Phasen wechselt eine Wallbox erst ab 500 W über der Mindestleistung für drei Phasen. Ohne Grenzverletzung sinkt ihr Strom höchstens alle 10 s. Als stromlos gilt sie nur mit Werten der Qualität `good`, die nach dem Pausieren gemessen sind.
- Reserve nachladen (ergänzt am 2026-12-31): Hat der Nutzer es am Speicher eingeschaltet (Standard aus), setzt die Regelung ihn 2 Prozentpunkte unter der Reserve auf `charge`, bis die Reserve erreicht ist, höchstens bis zur gemeldeten Entladegrenze. Halten nach ADR-039 hat Vorrang.
- Netzladen und Grenzen (ergänzt am 2027-01-01): Netzladen (Vorgabe `charge` und Nachladen der Reserve) beginnt nur, wenn die Ladeleistung unter alle Grenzen auf dem Pfad des Speichers passt. Ist eine Grenze beim Netzladen überschritten oder hält sie einen Verbraucher im Modus „An“ zurück, der ohne das Netzladen Platz hätte, geht zuerst der Speicher auf `normal`, frühestens nach 5 min lädt er wieder. Laufende Verbraucher prüft die Regelung in dieser Zeit gegen die Last ohne das Netzladen, bis der Zähler das Ende zeigt, höchstens 60 s; Neues prüft sie immer gegen die wirkliche Last. Es zählen nur der Netzanschluss und Stromkreise mit eigenem Zähler und gültiger Messung. Ohne guten Netzwert und in der Startphase gilt die Regel nicht.
- Phasen vor dem Start (ergänzt am 2027-01-01): Lädt eine umschaltbare Wallbox nicht und steht sie auf „Automatisch“, wählt die Regelung die Phasenzahl sofort nach dem Überschuss, mit mindestens 60 s zwischen zwei Wechseln; die Einschaltverzögerung bleibt. Während einer Sperrzeit und beim Laden gilt weiter die eingestellte Verzögerung. Die Einschaltschwelle ist damit die für eine Phase. Die Regeln für den stromlosen Wechsel gelten unverändert.
- Strom einer Handschaltung (ergänzt am 2027-01-01): Startet jemand die Wallbox am Gerät, ist der dort eingestellte Strom die Obergrenze, auch nach einer späteren Änderung am Gerät. Die Regelung geht nur darunter, wenn eine Grenze es verlangt, und danach höchstens bis zu diesem Strom zurück. „An“ in voltgate lädt weiter mit dem höchsten erlaubten Strom.
- Handschaltung am Gerät: Standard „Modus mit Ablauf“ (bis zum Gegenzustand oder zur eingestellten Zeit, Standard Mitternacht); wählbar „bleibt“ (Standard für Wallboxen) und „ignorieren“.
- Nach einem Neustart und nach dem Ende des Schattenbetriebs schaltet die Regelung erst nach 2 vollständigen Zyklen, mindestens 10 s. Der sichere Zustand gilt auch in dieser Zeit. Gegenläufige Befehle werden 2 s unterdrückt.
- „Schalten erlauben“ (ergänzt am 2026-12-18): Die Erlaubnis gibt es nur für Verbraucher, deren Verbindung `switch@1` oder `charger@1` hat; voltgate schaltet sie nur mit Erlaubnis. Ohne Erlaubnis misst die Regelung nur (Verbraucher mit `meter.power@1`, Art `meter`) und verwirft Vorgaben von Strategien; Modus und steuernde Befehle (`switch@1`, `charger@1`, `charger.phases@1`) über die API werden mit 409 `switching-not-allowed` abgewiesen, auch für API-Tokens. Neue Verbraucher starten ohne Erlaubnis, die Migration gibt sie denen, die bisher geschaltet wurden. Wer die Erlaubnis wegnimmt, setzt den Modus auf „Aus“ und beendet die Handschaltung, ohne dass ein Befehl gesendet wird. Speicher dürfen immer geschaltet werden (Batteriemodus der Strategien, Rückkehr auf `normal`); ihre Erlaubnis lässt sich nicht abschalten, damit kein Speicher in einem Modus wie `charge` stehen bleibt.
- Weniger Capabilities nach einem neuen Test (ergänzt am 2026-12-18, Plan T5): Verliert ein Verbraucher mit Erlaubnis unter „Verbindung bearbeiten“ seine Schalt-Capability (`switch@1` bzw. `charger@1`) oder wechselt sie (Wallbox ohne `charger@1`, aber mit `switch@1`), entzieht der Core die Erlaubnis wie beim Abschalten von Hand: Modus „Aus“, Handschaltung beendet, kein Befehl. Passt die Funktion eines Geräts nicht mehr zu den neuen Capabilities (z. B. Speicher ohne `battery@1`), lehnt der Core mit 409 `capability-missing` ab und ändert nichts; Dienst-Geräte zählen nie dazu. Reihenfolge: Eingaben prüfen, Funktionen prüfen, Erlaubnis entziehen, Verbindung speichern; scheitert das Speichern, bleibt der sichere Zustand. Die Shell warnt vorher („Schalten fällt weg“). Mehr Capabilities ändern an den Geräten nichts.

**Konsequenzen:**

- Zeitgrenzen sind global einstellbar, sicherer Zustand und Handschaltung pro Verbraucher; feste Schutzgrenzen (Haltezeiten, Höchstalter, Abstände) stehen im Code und in `docs/architecture.md` (ergänzt am 2026-12-22).
- Änderungen an diesem Verhalten schalten echte Geräte: immer mit Test im Simulator (→ ADR-028) und nur nach Rückfrage.

---

## ADR-016: Überschuss-Rechnung

**Status:** Akzeptiert (Plan E19, ergänzt am 2026-12-26)
**Datum:** 2026-12-13

**Entscheidung:**

- `available = −grid − batteryTerm + Σ(Leistung der von der Regelung eingeschalteten Smart-Verbraucher) − reserve`
- Die Leistung eines laufenden Verbrauchers ohne gültige Messung zählt mit seinem Bedarf (höherer Wert aus Nennleistung und gelernter Leistung), damit er sich nach dem Einschalten nicht selbst den Überschuss nimmt (ergänzt am 2026-12-26).
- `batteryTerm = batteryPower`, wenn SoC ≥ `priorityUntilSoc`, sonst `max(batteryPower, 0)`
- `need` = `nominalPower` bei Schaltgeräten, `minCurrent × 230 V × Phasen` bei Wallboxen
- Einschalten: `available ≥ need × sunShare` für `onDelay`; Ausschalten: `available − need × sunShare < −gridTolerance` für `offDelay`; danach belegt der Verbraucher seine Leistung.

**Konsequenzen:**

- Eine Ausschaltschwelle auf dem rohen Überschuss ließe Geräte weiterlaufen, die überwiegend aus dem Netz laufen; Entladung der Batterie speist Verbraucher nicht unbemerkt. Eigene Parameter `onThresholdPct` und `offThreshold` gibt es nicht.

---

## ADR-017: Eigene Uhr mit Zeitraffer

**Status:** Akzeptiert (Plan E20, ergänzt am 2026-12-28 und 2026-12-29)
**Datum:** 2026-12-13

**Entscheidung:**
Zeit und Timer nur über die `Clock` (`now`, `setTimeout`, `setInterval`), im Worker über `ctx.clock`. `timeScale` in `config.json` beschleunigt Core und Worker in Entwicklung und Tests; in Produktion ist es gesperrt.

Uhrzeiten und Tage rechnet der Code nur mit den Funktionen aus `packages/sdk/src/time.ts` in der Zeitzone des Hauses; `getHours`, `setHours` und verwandte Methoden verbietet ESLint (Ausnahme: Simulator).

**Konsequenzen:**

- ESLint verbietet `Date.now()`, `new Date()` ohne Argument und globale Timer in `packages/core/src`, `packages/sdk/src` und `addons/*/src`; Ausnahmen sind `packages/core/src/clock.ts` und `packages/sdk/src/worker/clock.ts`. Setzt ein ESLint-Block `no-restricted-globals` neu, übernimmt er die gemeinsame Liste, denn er ersetzt die Regel.
- Watchdog und Herunterfahren nutzen eine eigene Echtzeit-Uhr.
- E2E-Tests über einen simulierten Tag sind möglich.

---

## ADR-018: Schattenbetrieb und Import der Historie

**Status:** Akzeptiert (Plan E2)
**Datum:** 2026-12-13

**Kontext:**
Wallbox, Steckdosen und Batterie dürfen nur von einem System gesteuert werden. Wer von einem anderen Energiemanagement umsteigt, soll vor dem Umschalten sehen, ob voltgate gleich oder besser entscheidet.

**Entscheidung:**

- `dry-run` ist ein Core-Feature: Die Regelung entscheidet und protokolliert, sendet aber keine Befehle. Handschaltungen werden dabei nur protokolliert, denn das andere System schaltet weiter.
- Die Historie startet leer; Daten eines anderen Systems kommen über ein optionales Import-Addon mit `permissions.history: "write"` (`history.import`).

**Konsequenzen:**

- Der Core enthält keinen Code für ein bestimmtes Fremdsystem.
- Die Übersicht zeigt „Schattenbetrieb seit N Tagen“ (seit 0.6.0 in der Unterzeile des Seitenkopfs, mit Link zur Checkliste).

---

## ADR-019: Speicher und Migrationen

**Status:** Akzeptiert (Plan E12, ergänzt am 2026-12-16 und 2026-12-29)
**Datum:** 2026-12-13

**Entscheidung:**

- `voltgate.db` für Konfiguration, Addons (KV, Secrets), Verbindungen, Geräte, Haus und Sitzungen; `history.db` für Messreihen. Beide im WAL-Modus, `node:sqlite` hinter einer Repository-Schicht, ohne ORM.
- Messwerte puffert ein 24-h-Ringpuffer im RAM; geschrieben wird gesammelt alle `historyFlushInterval` (Standard 5 min) in einer Transaktion, um die SD-Karte zu schonen. Stufen `series_1m` (90 Tage), `series_15m` und `energy_day` (unbegrenzt).
- Nummerierte SQL-Migrationen je Datenbank. Eine Datenbank mit neuerem Schema als dem höchsten bekannten bricht den Start ab.
- Eine Migration, die in einem Release war, wird nie mehr geändert; jede Änderung ist eine neue Datei `NNN_beschreibung.sql` samt Eintrag in `index.ts`.
- Eine Migration muss auf einem Snapshot der Vorversion laufen, denn der Rollback spielt nur DB-Snapshots zurück (→ ADR-025).
- Eine Migration darf nach ihrem SQL in derselben Transaktion eine TypeScript-Funktion `up(db)` ausführen, die Daten umwandelt und Hinweise fürs Log liefert (`MigrationNote[]`, ergänzt am 2026-12-18). Ein Fehler in `up` rollt die ganze Migration zurück. `up` nutzt reine, getestete Funktionen und keine Uhr. `up` greift nur über eigenes SQL auf die Datenbank zu, nie über Repositories, Dienste oder Schemas des laufenden Codes, denn die ändern sich mit späteren Versionen. Doppeltes SQL ist hier gewollt (Ausnahme zu ADR-006). Der Import alter Backups schreibt ins aktuelle Schema und nutzt die Repositories. (ergänzt am 2026-12-29)

**Konsequenzen:**

- Bei Stromausfall fehlen höchstens die letzten Minuten der Historie.

---

## ADR-020: Anmeldung, Tokens und Secrets

**Status:** Akzeptiert (Plan E13, ergänzt am 2026-12-16, 2026-12-18, 2026-12-19, 2026-12-26, 2026-12-30 und 2026-12-31)
**Datum:** 2026-12-13

**Entscheidung:**

- Benutzer mit Anmeldename (eindeutig ohne Groß-/Kleinschreibung), Name, Rolle `admin` oder `user` und Passwort (`scrypt`). Den ersten Admin legt das Setup beim ersten Start in der UI an; weitere Benutzer legt ein Admin an. Lesen ohne Login ist erlaubt und lässt sich abschalten (2026-12-18).
- Eine Admin-Sitzung hat die Stufe `admin`, eine User-Sitzung die Stufe `read`. Die Rolle wird je Anfrage gelesen; ein Wechsel wirkt sofort. Der letzte Admin lässt sich weder löschen noch herabstufen, niemand löscht sich selbst (2026-12-18).
- Freigaben: Ein Admin gibt Usern einzelne Geräte zum Schalten frei, in der UI auch je ganzem Raum. Freigebbar sind Speicher und Verbraucher mit Schalter bzw. Wallbox. Geschaltet wird nur, was „Schalten erlauben“ hat; die Erlaubnis geht der Freigabe vor. Eine User-Sitzung kommt an Core-Routen mit höherer Stufe nur durch, wenn die Route ihre Geräte nennt (`config.grant`) und eines davon freigegeben ist: Modus eines Verbrauchers, steuernde Befehle einer Verbindung (Geräte nach `controlOwner`) und Strategie-Ziele eines Knotens. Sonst 403 `not-granted`. Addon-Routen ab `control` bleiben für User gesperrt. Dieselbe Regel (`canSwitch`, `canSetTarget`) gilt in Core, Shell und Views. Tokens `control` schalten wie bisher alles, setzen aber keine Strategie-Ziele (2026-12-18).
- Eine User-Sitzung ändert die Benachrichtigungen „Gestartet“ und „Fertig“ jedes Verbrauchers, auch ohne Freigabe. Alle übrigen Benachrichtigungen und die Erkennung von „Fertig“ ändert nur die Stufe `admin`; Tokens `read` und `control` und Anfragen ohne Anmeldung ändern nichts. Dieselbe Regel (`canSetNotification`) gilt in Core und Shell (2026-12-30, → ADR-040).
- Falscher Anmeldename und falsches Passwort ergeben dieselbe Antwort, auch in der Laufzeit. Sperre nach Fehlversuchen je Client und je Anmeldename (mit höherer Schwelle, auch für unbekannte Namen) (2026-12-18).
- WS-Themen können eine eigene Stufe verlangen; der Core prüft sie beim Abonnieren (403 `forbidden` als `error`-Nachricht). Die Stufe eines Sockets gilt ab dem Verbindungsaufbau; damit ein offener Socket keine Admin-Themen behält, beendet das Herabstufen von `admin` zu `user` die Sitzungen des Benutzers, auch die eigene. Die Discovery (REST und WS-Thema) ist nur für Admins, weil Funde Vorbelegungen der Verbindung enthalten können (2026-12-19).
- Neue Benutzer und `voltgate reset-password [anmeldename]` bekommen ein Startpasswort, das der Core erzeugt und genau einmal anzeigt. Bis zum eigenen Passwort ist die Sitzung nur lesend; schreibend geht nur der Passwortwechsel. Zurücksetzen, Löschen und Passwortwechsel beenden die Sitzungen des Benutzers, auch offene WebSockets (2026-12-18).
- Session-Cookie `HttpOnly`, `SameSite=Strict`; Origin-Prüfung bei schreibenden Anfragen statt CSRF-Token.
- Je Protokoll ein eigenes Cookie: über HTTPS nur `__Host-voltgate_session` (`Secure`), über HTTP nur `voltgate_session`. Über HTTPS verlangt die Origin-Prüfung, auch beim WebSocket, zusätzlich das Protokoll `https:` (2026-12-31, → ADR-041).
- Der Core beantwortet nur Anfragen an erlaubte Hosts: IP-Adressen, `localhost`, den Hostnamen des Systems, Namen ohne Punkt, die Endungen `.local`, `.lan`, `.home.arpa`, `.internal`, `.localdomain` und `.fritz.box` sowie eigene Domains aus den Einstellungen (nur Admins, gilt sofort) oder aus `allowedHosts` in `config.json`; sonst 421 `host-not-allowed`. Das schützt vor DNS-Rebinding, auch Setup, Lesen ohne Anmeldung, statische Dateien und WebSocket (2026-12-26).
- Laufende Prüfungen eines Passworts zählen für die Sperre wie Fehlversuche. Die Stufe prüft der Core, bevor er den Body liest; nur User-Sitzungen an Routen mit Freigabe danach. Offene WebSockets schließen beim Ende der Sitzung, beim Widerruf des Tokens und beim Abschalten von „Lesen ohne Anmeldung“ (2026-12-26).
- Sitzungen speichern nur den sha256 des Cookies, dazu Gerät und Browser (aus dem User-Agent beim Login, nicht der rohe User-Agent) und die letzte Aktivität auf 5 min genau. Jeder Benutzer sieht nur seine eigenen Sitzungen, nach außen mit einer Kurzkennung aus dem sha256, und meldet einzelne oder alle anderen ab (2026-12-18).
- Das Backup der Konfiguration (Version 3) enthält Benutzer, Freigaben, Favoriten und API-Tokens, Passwörter und Tokens nur als Hash, keine Sitzungen. Der Import ersetzt Benutzer und Tokens und beendet alle Sitzungen; ein Backup ohne Admin wird abgewiesen. Ältere Backups lassen Benutzer und Tokens unverändert. Das Backup enthält Hashes von Passwörtern und Tokens; die Datei ist zu schützen (2026-12-18).
- API-Tokens mit den Scopes `read`, `control`, `admin`; gespeichert wird nur der sha256. Tokens sind Programme des Hauses: Nur Admins legen sie an, sie hängen an keinem Benutzer und bleiben gültig, wenn ihr Urheber gelöscht wird (2026-12-18).
- Jede Route unter `/api/` gibt `config.scope` an (`public`, `read`, `control`, `admin`); fehlt sie, startet der Core nicht. Addon-Routen geben ihre Stufe ebenfalls an.
- Secrets der Addons verschlüsselt mit AES-256-GCM und einem Schlüssel `secret.key` im Datenverzeichnis. Getrennte Schlüssel je Zweck gibt es nicht: Sie lägen im selben Datenverzeichnis auf derselben SD-Karte und brächten keinen Schutz.

**Konsequenzen:**

- Skripte melden sich mit `{login, password}` an; ein Login nur mit Passwort gibt es nicht mehr (2026-12-18).
- Das Log nennt bei Änderungen den Urheber (`by=<anmeldename>` bzw. `by=token:<id>`), nie ein Passwort oder Startpasswort (→ ADR-022).
- Views bekommen Settings ohne Secrets.
- Views fragen `ctx.canSwitch(assetId)` bzw. `ctx.canSetTarget(nodeId)`, statt die Stufe selbst zu prüfen; `SessionInfo.switchable` nennt die freigegebenen Geräte bzw. `"all"` (2026-12-18).

---

## ADR-021: Fehlerformat und Statuscodes

**Status:** Akzeptiert (2026-12-16, ergänzt am 2026-12-29)
**Datum:** 2026-12-16

**Kontext:**
voltgate ist mehrsprachig und hat Dritte als API-Nutzer (Home Assistant, Skripte). Der anzeigbare Text gehört deshalb in den Client, ein stabiler Code in die API.

**Entscheidung:**

- Fehler entstehen als `HttpError(status, code, message, details)` und gehen als `{code, message, details}` an den Client. Erfolg ist der Rohwert ohne Hülle.
- `code` ist ein stabiler Bezeichner in kebab-case und Teil der API (→ ADR-005). `message` ist technischer englischer Text für Logs und Skripte, nicht für die Anzeige.
- Angezeigt wird `core.error.<code>` über `apiErrorText`, mit `details` als Parametern; Shell und Views nutzen dieselbe Funktion. Jeder Code aus Core, Updater und SDK hat seine Übersetzung in de und en; ein Test gleicht die Codes im Quelltext mit den Sprachdateien ab. Eigene Codes der Addons sind ausgenommen, für sie gilt `message`. (geändert am 2026-12-29)
- Fehler in Status-Objekten (Release-Prüfung, Update, Katalog) haben dieselbe Form `{code, message, details}`. Die Oberfläche zeigt den übersetzten Text, `message` nur unter „Technische Details“. Der Fehlerzustand eines Addons bleibt technischer Text, weil er aus fremdem Code stammen kann. (ergänzt am 2026-12-29)
- Schemafehler liefern `validation` mit dem ersten Befund in `details.issues`. Ajv läuft ohne `allErrors`, weil Ajv davon bei Eingaben aus unbekannter Quelle abrät (Validierungszeit wächst mit der Zahl der Fehler).
- Statuscodes:

| Code | Bedeutung                                                        |
| ---- | ---------------------------------------------------------------- |
| 400  | Anfrage strukturell ungültig (Schema, kein JSON, Nachricht)      |
| 422  | schemakonform, aber fachlich ungültig (→ ADR-033)                |
| 401  | nicht angemeldet bzw. Token ungültig                             |
| 403  | Stufe reicht nicht, Origin falsch, Berechtigung des Addons fehlt |
| 404  | nicht gefunden                                                   |
| 405  | Methode an einer Addon-Route nicht erlaubt                       |
| 409  | Konflikt (existiert schon, Version veraltet, Abhängigkeit)       |
| 413  | Upload oder KV-Speicher zu groß                                  |
| 421  | Hostname nicht erlaubt (→ ADR-020)                               |
| 429  | Sperre nach Fehlversuchen                                        |
| 501  | Addon bzw. Gerät kann die Methode oder den Befehl nicht          |
| 502  | Gerät, Addon oder Katalog hat fehlerhaft oder nicht geantwortet  |
| 503  | Funktion nicht eingerichtet oder vorübergehend nicht verfügbar   |

- Rohe Fehlermeldungen von Geräten, Katalogen oder fremden Diensten gehen nie als Anzeigetext an die UI; sie stehen als Kontext im Log bzw. in `details`.

**Konsequenzen:**

- Unbekannte Codes zeigt die Shell mit `message` als Rückfall.

---

## ADR-022: Logging

**Status:** Akzeptiert (2026-12-16)
**Datum:** 2026-12-16

**Entscheidung:**

- Der Core loggt logfmt über `createLogger` nach stdout/stderr (journald) und in einen Ringpuffer für die Systemseite; Addons über `ctx.logger` (beim Core mit `addon=<id>`). Kein `console.*` (ESLint).
- Fehler aus `async`-Abläufen enden an einer Grenze, die sie fängt und loggt (Fastify-Error-Handler, `main`, UI-Handler). Lokales try/catch nur, um Kontext zu ergänzen oder erwartete Fehler zu behandeln.
- **Nie in Log, Fehlertext oder `details`:** Passwörter und Hashes, Session-Cookies, API-Tokens, Secrets der Addons (z. B. Cloud-Tokens, Gerätepasswörter), `secret.key`, private Schlüssel, vollständige Bodies von Anfragen an Geräte und Clouds.
- Gerätedaten (Leistung, SoC) und IP-Adressen im LAN dürfen ins Log.
- Das Backup der Konfiguration ist kein Log: Es enthält Hashes von Passwörtern und Tokens (nur für Admins, `admin`); die Datei ist zu schützen (2026-12-18).

**Konsequenzen:**

- Logs der Systemseite und von `voltgate-addon dev` lassen sich gefahrlos in Fehlerberichte kopieren.
- Befehle, Regelzyklus bei `debug`, Log-Level zur Laufzeit, Priorität im Journal und Journal-Download → ADR-038.

---

## ADR-023: HTTP-Security-Header

**Status:** Akzeptiert (2026-12-16, ergänzt am 2026-12-18 und 2026-12-31)
**Datum:** 2026-12-16

**Kontext:**
Die Shell schaltet Geräte und installiert Code; sie soll nicht in fremde Seiten eingebettet werden können. Addon-Assets und Uploads werden aus demselben Origin ausgeliefert wie die Shell.

**Entscheidung:**
Ein `onSend`-Hook (`server/plugins/security-headers.ts`) setzt für alle Antworten, auch Fehler, 404 und statische Dateien:

- `X-Content-Type-Options: nosniff`
- `Content-Security-Policy: frame-ancestors 'none'` und `X-Frame-Options: DENY`
- `Referrer-Policy: same-origin`

Ausnahme (2026-12-18, → ADR-034): Die Kacheln der Karte unter Haus › Standort tragen `referrerpolicy="origin"`. Der Kachel-Server erhält damit nur die Herkunft der Shell (z. B. `http://voltgate.local`), keinen Pfad; OpenStreetMap verlangt einen gültigen Referer. Alle anderen Anfragen behalten `same-origin`.

Keine vollständige CSP: Views von Addons laden Module über die Import Map, eine `script-src` müsste jedes Addon kennen. Kein HSTS: Standard ist HTTP im LAN, und wer HTTPS (`https` in `config.json`) wieder abschaltet, wäre im Browser ausgesperrt. Das gilt auch für HTTPS mit eigenem Stammzertifikat: HTTP bleibt daneben erreichbar (2026-12-31, → ADR-041).

**Konsequenzen:**

- `packages/core/test/security-headers.test.ts` prüft die Header an Shell, geteilten Modulen, API, 404 und abgelehnten Anfragen.
- Einbetten der Shell per iframe (z. B. in Home Assistant) geht nicht; wird das gebraucht, kommt eine Einstellung für erlaubte Origins.

---

## ADR-024: Paket und Dienst

**Status:** Akzeptiert (Plan E15, ergänzt am 2026-12-31)
**Datum:** 2026-12-13

**Entscheidung:**

- `.deb` für `arm64` und `amd64`, gebaut mit nfpm, mit eigener, gepinnter und OpenPGP-geprüfter Node-Runtime unter `/opt/voltgate/node` (Trixie liefert nur Node 20). Jedes .deb höchstens 50 MB.
- systemd `Type=notify` mit Watchdog, User `voltgate`, `ProtectSystem=strict`. `READY=1` nach dem ersten Regelzyklus, `WATCHDOG=1` alle 20 s über `systemd-notify` (`NotifyAccess=all`, weil Node keine Unix-Datagram-Sockets kann).
- `/etc/voltgate/config.json` ist Conffile und bleibt bei Updates. Port Standard 80; bei belegtem Port 80 setzt nur die Erstinstallation 8080.
- Schaltet ein Admin HTTPS ein, hört der Dienst zusätzlich auf Port 443 (`httpsPort`). Schlüssel und Zertifikate liegen in `/var/lib/voltgate/tls/` (Ordner 0700, Dateien 0600), `purge` löscht sie (2026-12-31, → ADR-041).

**Konsequenzen:**

- Paket-Änderungen prüft `npm run test:package` in Docker unter systemd (Inhalt, Rechte, Watchdog, remove/purge).
- Der Dienst ist Mitglied der Gruppe `systemd-journal`, um das Journal für den Download zu lesen → ADR-038.

---

## ADR-025: Signiertes Self-Update mit Rollback

**Status:** Akzeptiert (Plan E15)
**Datum:** 2026-12-14

**Entscheidung:**

- Der Core prüft `release.json` + `.minisig` (→ ADR-008) und legt nur eine Anforderung ab. Installiert wird von einem Root-Updater, gestartet über eine Path-Unit.
- Der Updater prüft Signatur, Version, Größe und sha256 erneut, legt DB-Snapshots (`VACUUM INTO`) an, installiert und wartet bis 120 s auf `health.json` der neuen Version. Sonst spielt er Snapshots und altes Paket zurück (`rolled-back`).
- Snapshot, Restore und Aufräumen laufen als Unterprozess mit uid/gid des Dienst-Users aus einer Kopie des Updaters; root folgt keinem Symlink in Verzeichnissen, die der Dienst-User kontrolliert.

**Konsequenzen:**

- Änderungen am Updater sind sicherheitskritisch (läuft als root) und brauchen die Sicherheitsprüfung aus `CLAUDE.md`.
- Release-Quelle ist in `config.json` überschreibbar (`releaseUrl`, `releaseKey`), damit Updates vor Plan 3 lokal testbar sind.

---

## ADR-026: Versionen, Tags und Release-Hinweise

**Status:** Akzeptiert (Plan E25)
**Datum:** 2026-12-16

**Entscheidung:**

- Core-Releases heißen wie ihr Tag `<version>` (ohne `v`, gleicher Tag wie der Release-Commit) und tragen `release.json` für das Self-Update über `releases/latest`. Release-Commits tragen nur die Versionsnummer als Titel.
- Addon-Releases heißen `<id>-v<version>`; im Core-Repo immer mit `gh release create … --latest=false`. Jedes Addon hat eine eigene Version, im Addons-Repo eine eigene `RELEASES.md`.
- `voltgate-addon release` baut nur Addons, deren Version noch nicht im Katalog steht, und schreibt ihren Katalog-Eintrag.
- `RELEASES.md` (je Version `## X.Y.Z (Datum)`) ist für Nutzer geschrieben, nicht für Entwickler; Änderungen der Addon-API stehen dort unter einer eigenen Überschrift für Addon-Autoren.

**Konsequenzen:**

- Veröffentlichen (Tag pushen, GitHub-Release, Katalog-Commit, Signieren mit echtem Schlüssel) geschieht nur auf ausdrücklichen Wunsch.

**Ergänzung „Ablauf“ (Status: Akzeptiert, 2026-12-19):**

- Release-Hinweise entstehen mit der Änderung unter `## Unveröffentlicht` oben in `RELEASES.md` (Core und je Addon); beim Release wird daraus `## X.Y.Z (Datum)` und darüber eine neue, leere `## Unveröffentlicht`.
- Veröffentlicht wird über `npm run release -- core <stufe>` bzw. `npm run release -- addons <id>:<stufe> …` im Core-Repo: Vorbedingungen und Prüfungen, alles lokal vorbereitet (Commit, Tag, signiertes Paket, Vendor), dann eine Zusammenfassung und genau eine Rückfrage, bevor etwas nach außen geht. `--yes` überspringt sie nur auf ausdrücklichen Wunsch; das echte Signieren mit Passwort bleibt beim Menschen im Terminal.
- Die Vendor-Tarballs in `voltgate-addons` und `voltgate-catalog` heißen fest `vendor/voltgate-{sdk,cli,ui}.tgz`; ein Vendor-Update ändert `package.json` nicht.

**Ergänzung „Entwurf vor der Rückfrage“ (Status: Akzeptiert, 2026-12-29):**

- `release core` lädt die `.deb` vor der Rückfrage als Entwurf eines GitHub-Releases hoch, sichtbar nur für Personen mit Schreibrecht am Repo. Tag, Commits, `release.json` und Signatur gehen erst nach der Rückfrage nach außen.
- Rückfrage und Passwort des Release-Schlüssels liegen direkt hintereinander am Ende. Signiert wird weiterhin nur vom Menschen im Terminal.
- Freigeschaltet wird der Entwurf erst, wenn der Tag gepusht ist und die SHA-256 aller Dateien auf GitHub den lokalen entsprechen.
- `release core` wartet nicht auf die Freigabe des Katalogs; `release addons` wartet und prüft den Index.

---

## ADR-027: Konventionen, die Werkzeuge erzwingen

**Status:** Akzeptiert (Plan E16)
**Datum:** 2026-12-13

**Entscheidung:**

- Funktionen höchstens 20 Zeilen ohne Leer- und Kommentarzeilen, auch Lit-`render` (ESLint `max-lines-per-function`); ausgenommen Testdateien und Test-Infrastruktur, nicht aber `packages/sdk/src/testing/`.
- Kein `console.*`, Zeit nur über die Uhr (→ ADR-017), `config.scope` an jeder Route (→ ADR-020), API-Snapshots (`api:check`), generierte Doku (`docs:check`), Prettier, `tsc -b`.
- Code und Bezeichner auf Englisch, Kommentare und Doku auf Deutsch, Commits als Conventional Commits auf Deutsch.

**Konsequenzen:**

- `npm run lint` ist das Gate vor jedem Abschluss; eine Regel wird nicht gelockert, um Code durchzubringen.

---

## ADR-028: Teststrategie

**Status:** Akzeptiert (2026-12-16, ergänzt am 2026-12-26 und 2026-12-29)
**Datum:** 2026-12-16

**Kontext:**
Eine Prozentzahl für die Coverage passt nicht zugleich zu reiner Logik (Regelung, Allokator) und zu UI-lastigem Code (Views).

**Entscheidung:**
Kein Prozent-Ziel für die Coverage, sondern Pflicht-Testfälle:

- Jede Route unter `/api/` hat einen Test über den echten Server (`startTestCore` + `inject`), auch für die abgelehnte Stufe (401/403).
- Jedes Modul mit eigener Logik hat Unit-Tests; Regelung, Allokator und Strategien mit festen Prozessabbildern. Eine eigene Testdatei ist nicht nötig, wenn Tests des aufrufenden Moduls das Verhalten nachweislich vollständig prüfen.
- Jede View hat einen `*.view.test.ts` (happy-dom); Abläufe über mehrere Seiten testet Playwright (`desktop` und `mobile`).
- Jedes Element der Shell, das über die API schreibt (direkt oder über einen Helfer), hat einen Test mit happy-dom in `packages/shell/test/`. Er prüft die Anfrage (Methode, Pfad, Body), die Anzeige eines Fehlers und bei Rückfragen den Abbruch ohne Anfrage. Ein Test in `scripts/test/` stellt sicher, dass es zu jedem dieser Elemente einen Test gibt. Elemente, die nur anzeigen, brauchen keinen; Modelle und Controller der Shell haben Unit-Tests wie jedes Modul mit eigener Logik.
- Addon-Worker werden mit `createWorkerHarness` gegen den Fake-Core getestet, Geräteprotokolle gegen HTTP-Fakes, nie gegen echte Hardware.
- Kryptografie, die ein fremdes Werkzeug oder Protokoll nachbildet (minisign, Tapo KLAP/TPAP), wird gegen Testvektoren geprüft, die das Original erzeugt hat, nicht nur im Roundtrip.
- Änderungen an `packaging/` oder `packages/updater` laufen zusätzlich durch `npm run test:package`.
- Ein generischer Test ruft jede geschützte Route aus der OpenAPI-Spezifikation mit jeder zu niedrigen Stufe auf und erwartet 401/403, Routen mit `read` mit abgeschaltetem Lesen ohne Anmeldung. Sicherheitsverhalten der Regelung (→ ADR-015, ADR-039) hat zusätzlich Tests über mehrere Zyklen, die die Befehle je Gerät zählen (ergänzt am 2026-12-26).

**Konsequenzen:**

- Ein Fehler bekommt zuerst einen Test, der ihn zeigt.

---

## ADR-029: UI-Vertrag: Slots, Web Components, Import Map

**Status:** Akzeptiert (Plan E8, ergänzt am 2026-12-17, 2026-12-18, 2026-12-21 und 2026-12-23)
**Datum:** 2026-12-13

**Entscheidung:**

- View-Addons liefern Web Components für die Slots `page`, `dashboard.card`, `consumer.actions`, `storage.actions`, `device.detail` und `settings.section`. Die Shell nimmt nur Slots auf.
- Der Core erzeugt eine Import Map mit den geteilten Modulen `lit`, `@voltgate/ui` und `@voltgate/sdk/view`.
- Theme-Tokens sind CSS-Variablen und wirken durchs Shadow DOM. Die Standard-Views sind selbst mitgelieferte View-Addons.
- Elemente einer View heißen `<addon-id>-…`.
- Seiten zeichnen ihren Kopf selbst mit `voltgate-page-header`; die Shell nimmt Slots auf und zeichnet nur Rahmen und Navigation (2026-12-17).
- Die Slots `consumer.actions` (Props `{consumer}`), `storage.actions` (`{storage}`) und `device.detail` (`{device}`) hostet das Gerätedetail der Shell (`#/devices/<id>`), die ersten beiden in der Karte „Strategien“; ohne Views entfällt die Karte (2026-12-18).
- Karten im Slot `dashboard.card` bekommen neben `ctx` die Props `arranging` (die Übersicht wird angeordnet) und `options` (Einstellungen der Karte für den Benutzer, gespeichert als `cardOptions` mit der Anordnung). Nur beim Anordnen bietet eine Karte ihre Einstellungen an; Änderungen meldet sie mit dem Ereignis `voltgate-card-options`, der Slot-Host ergänzt den Schlüssel der Karte. Die Zellen einer Zeile sind gleich hoch (2026-12-21).
- Die Karte „Strategien“ zeichnet die Shell selbst aus den Settings-Schemas der Strategien, mit gemeinsamem Entwurf und Vorschau. Die Slots `consumer.actions` und `storage.actions` bleiben für Views fremder Addons und stehen unter „Weitere Einstellungen“; die mitgelieferten Strategien bringen keine View mehr mit (ergänzt am 2026-12-23).

**Konsequenzen:**

- `lit@3` und `@voltgate/ui` gehören zur API (→ ADR-005), darunter `voltgate-page-header` und `voltgate-icon`.
- Weil die Standard-Views Addons sind, zeigt sich früh, ob der Vertrag reicht.

---

## ADR-030: UI-Technik

**Status:** Akzeptiert (Plan E9, ergänzt am 2026-12-17 und 2026-12-18)
**Datum:** 2026-12-13

**Entscheidung:**
Lit 3 für Shell, `@voltgate/ui` und Standard-Views. Live-Daten über einen eigenen `ReactiveController` (`LiveController`), der `ctx.subscribe` kapselt; `@lit-labs/signals` wird nicht genutzt (Polyfill nicht für Produktion gedacht). uPlot für Zeitreihen, der Energiefluss ist eigenes SVG. Hash-Router; Seiten-Addons erhalten `#/a/<addon-id>/…`.

- Kernseiten haben feste Routen (`#/overview`, `#/history`, `#/devices` mit `#/devices/<id>` und `#/devices/new`, `#/house` mit `#/house/<reiter>`, `#/addons` mit `#/addons/<reiter>` und `#/addons/<addon-id>`, `#/settings` mit `#/settings/decisions`, `#/users` mit `#/users/<id>`, `#/account`, `#/more`); Pflicht-Views sind nur dort erreichbar. Seiten fremder Addons bleiben unter `#/a/<addon-id>/…` (2026-12-17).
- Navigation in zwei Gruppen: „Betrieb“ (Übersicht, Geräte, Verlauf, Seiten der Addons) für alle, „Verwaltung“ (Haus, Benutzer, Addons, Einstellungen) nur für den Admin. Mobil vier Reiter (Übersicht, Geräte, Verlauf, Mehr) und „Mehr“ (2026-12-18). Angemeldete User sehen mobil statt „Mehr“ den Reiter „Konto“; „Mein Konto“ listet dann die übrigen Addon-Seiten (2026-12-18).
- Alte Routen werden nicht weitergeleitet; Unbekanntes führt zur Übersicht.

**Konsequenzen:**

- Addon-Autoren können die Standard-Views als Vorlage nehmen.
- Lesezeichen auf `#/a/view-overview`, `#/a/view-history`, `#/a/view-site`, `#/a/view-consumers` und die alten Reiter `#/settings/<reiter>` landen in der Übersicht.

---

## ADR-031: `@voltgate/ui` als Standardlösung

**Status:** Akzeptiert (2026-12-16, ergänzt am 2026-12-17 und 2026-12-29)
**Datum:** 2026-12-16

**Entscheidung:**

- Shell und Views nutzen die Bausteine aus `@voltgate/ui` (Formular aus dem Settings-Schema, Karte, Button, Banner, Diagramm, Modus-Schalter, sortierbare Liste …), bevor sie eigene bauen.
- Farben, Abstände und Schriften nur über Theme-Tokens, keine festen Farbwerte in Shell und Views.
- Aufnahmeregel: Braucht eine zweite View denselben Baustein, wandert er nach `@voltgate/ui`.
- Eine bewusste Abweichung in einer mitgelieferten View wird als ADR festgehalten.
- Abgeleitete Tönungen (z. B. `tint-primary`, `success-subtle`, `divider`), Schriftstufen, das Gewicht 700, Radien und Layoutmaße (`layout-*`) sind eigene Tokens, hell und dunkel (Entwurf A „Klar“, 2026-12-17).
- Innenmaße von Bausteinen in `@voltgate/ui` und der Rahmen-Elemente der Shell (Seitenleiste, mobile Reiter, Benutzerblock) dürfen feste Werte sein. Seiten in Shell und Views setzen Abstände nur über Tokens (`space-*`, `layout-*`).
- Die Stufen `space-0-5`, `space-1-5` und `space-2-5` (2, 6 und 10 px) sind für dichte Listen und Tabellen gedacht. `npm test` prüft feste `px`-Werte für `gap`, `margin` und `padding` in Seiten, Views und den gemeinsamen Stilen der Shell. Ausgenommen sind Rahmen-Elemente und Geometrie wie der Versatz einer Kartennadel.
- Touch-Ziele sind mindestens 40 px hoch (`layout-touch`), umgesetzt über `@media (pointer: coarse)`.

**Konsequenzen:**

- Ein späterer Theming-Editor (Plan 3) wirkt auf alle Views.
- Fremde Addons dürfen abweichen; die Vorlage von `create-addon` folgt der Regel.

---

## ADR-032: Ansprache und Texte

**Status:** Akzeptiert (2026-12-16)
**Datum:** 2026-12-16

**Entscheidung:**

- Deutsche Texte sprechen den Nutzer mit „du“ an, englische neutral.
- Begründungen der Regelung sind ganze Sätze, die sagen, was die Regelung tut und warum („Wallbox pausiert: Überschuss unter Mindestleistung seit 5 min“).
- Fehlertexte sagen, was der Nutzer tun kann, statt einen Fehlercode zu wiederholen.

**Konsequenzen:**

- Neue Schlüssel kommen immer in `de.json` und `en.json` zugleich.

---

## ADR-033: 422 für fachlich ungültige Eingaben

**Status:** Akzeptiert (2026-12-16)
**Datum:** 2026-12-16

**Kontext:**
Der Core lieferte für Schemafehler und fachliche Fehler gleichermaßen 400. Clients (Home Assistant, Skripte, Views) konnten am Status nicht erkennen, ob die Anfrage kaputt ist oder ihr Inhalt nicht passt. Vor `1.0.0` lässt sich das ohne neue Major-Version ändern (→ ADR-005).

**Entscheidung:**
Die Grenze ist das Schema der Schnittstelle selbst (REST-Route, WebSocket-Nachricht, RPC-Methode):

- **400** – die Anfrage verletzt dieses Schema oder ist nicht lesbar: Schemafehler (`validation`), kein JSON, kein ZIP (`zip-invalid`), ungültige WebSocket-Nachricht (`invalid-message`), RPC-Parameter gegen das Schema (`invalid-params`), Wert im KV nicht als JSON darstellbar (`kv-invalid`).
- **422** – die Anfrage erfüllt dieses Schema, verletzt aber Regeln, die von Zustand oder Definitionen abhängen (Settings-Schema eines Addons, Befehle einer Capability, Geräte und Stromkreise, Manifest, Zeitraum): z. B. `settings-invalid`, `function-invalid`, `circuit-cycle`, `strategy-target-invalid`, `range-invalid`, `invalid-range`, `unknown-consumer`, `invalid-session`, `event-invalid`, `backup-version`, `backup-no-admin`, `backup-invalid`, `manifest-invalid`, `manifest-missing`, `entry-missing`, `zip-slip`, `capability-unknown`, `command-unknown`, `command-invalid`, `engines-mismatch`. Eigene Prüfungen in Addon-Routen gelten als Regeln des Addons und ergeben ebenfalls 422.
- `AddonError` ohne eigenen Status ergibt 422.
- Konflikte mit dem gespeicherten Zustand bleiben 409, fehlende Objekte 404.
- Der `code` eines Fehlers ändert sich dabei nicht, nur der Status.
- Der Worker-Harness (`createWorkerHarness`) antwortet mit denselben Statuscodes wie der Core.

**Konsequenzen:**

- API-Änderung mit `PLATFORM_API_VERSION` `1.0.0-beta.20`; jede Route mit fachlichen Fehlern führt 422 im OpenAPI-Schema. Hinweis in `RELEASES.md` unter der Überschrift für Addon-Autoren.
- Die Shell zeigt Fehler über den `code` an (`apiErrorText`) und ist nicht betroffen. Clients, die auf 400 prüfen, müssen 422 ergänzen.
- Addons, die in eigenen Routen fachliche Prüfungen mit 400 beantworten, stellen auf 422 um. Im Addons-Repo betraf das nur `evcc-import` (`invalid-mapping`, ab 1.0.1); Tests, die den Harness auf `settings-invalid` prüfen, prüfen den Code und waren nicht betroffen.

---

## ADR-034: Externe Dienste für Standort und Karte

**Status:** Akzeptiert (Plan T4 E2–E4, 2026-12-18)
**Datum:** 2026-12-18

**Kontext:**
Haus › Standort soll eine Adresse suchen, den Standort auf einer Karte zeigen und die Zeitzone vorschlagen. Die Anlage läuft im LAN ohne eigenen Cloud-Dienst (→ ADR-001). Nominatim verlangt eine Kennung der Anwendung im User-Agent (der Browser kann sie nicht setzen), höchstens eine Anfrage je Sekunde, keine Autovervollständigung und einen austauschbaren Dienst. Die OSM-Kacheln verlangen einen gültigen Referer; die Shell sendet sonst keinen (`Referrer-Policy: same-origin`, → ADR-023).

**Entscheidung:**

- **Adresssuche über den Core:** `POST /api/v1/house/geocode {q}` (Scope `admin`, POST, damit die Adresse in keinem URL-Log steht) fragt `geocodeUrl` (Standard `https://nominatim.openstreetmap.org`) mit `User-Agent: voltgate/<version> (+https://github.com/voltgate/voltgate)` und der Sprache der Shell. Cache 24 h im RAM (höchstens 200 Einträge), Anfragen nacheinander mit mindestens 1 s echter Zeit Abstand, auch im Zeitraffer, Timeout 10 s, höchstens 1 MB. Gesucht wird nur nach Enter bzw. „Suchen“. Ins Log kommen Anzahl, Cache und Dauer, bei Fehlern nur Status bzw. Art des Fehlers, nie URL oder Adresse. Fehler: 503 `geocode-disabled`, 502 `geocode-failed`.
- **Karte im Browser:** `<voltgate-location-map>` in der Shell (Web-Mercator in reinen Funktionen, keine Abhängigkeit) lädt die Kacheln aus `tileUrl` (Standard `https://tile.openstreetmap.org/{z}/{x}/{y}.png`) als `<img referrerpolicy="origin">`. Die Attribution „© OpenStreetMap-Mitwirkende“ ist immer sichtbar. Kacheln laufen nicht über den Core, weil sie dort mindestens 7 Tage gecacht und damit auf die SD-Karte geschrieben werden müssten (→ ADR-019).
- **Zeitzone ohne Dienst:** aus Ländercode des Treffers und `zone.tab` der tzdata (gemeinfrei, generiert nach `packages/shell/src/pages/house/zones.ts`): die Hauptzone des Landes, nur für Länder mit Zonen in der Fläche (`MULTI_ZONE_COUNTRIES`) die nächstgelegene. Nur ein gewählter Treffer schlägt eine Zone vor; Pin und Eingabe von Hand ändern sie nicht.
- **Abschaltbar:** `geocodeUrl` und `tileUrl` in `config.json`; leer heißt aus. Ohne Suche bleiben Breite und Länge als Felder, ohne Karte entfällt sie. `GET /api/v1/house/location-services` (Scope `admin`) sagt der Shell, was eingerichtet ist.
- **Gespeichert** werden nur Breite, Länge und Zeitzone; die Adresse bleibt eine Notiz für Admins (→ ADR-022).

**Konsequenzen:**

- Die Adresse verlässt bei einer Suche die Anlage (an `geocodeUrl`), die Kartenausschnitte gehen mit der Herkunft der Shell als Referer an `tileUrl`. Die Seite sagt das im Hinweis zum Datenschutz.
- Tests fragen nie das Internet: `startTestCore` und die E2E-Tests setzen beide Felder leer, `e2e/helpers/fake-geo.mjs` ersetzt Nominatim und Kacheln. `startVoltgateWithAddon` startet mit `offline: true`.
- `zone.tab` wird mit `scripts/gen-zones.mjs` erneuert; Eintrag in `THIRD_PARTY_NOTICES.md`.
- Ein Core ≤ 0.8.0 kennt die Felder nicht und startet mit ihnen nicht; vor einem Downgrade sind sie aus `config.json` zu entfernen.

---

## ADR-035: API-First und Schichten im Core

**Status:** Akzeptiert (2026-12-20)
**Datum:** 2026-12-20

**Kontext:**
Shell, Views und Dritte (Home Assistant, Skripte) sollen dasselbe können und dieselben Regeln durchlaufen. Liegt eine Fachregel in einer Route oder eine Abfrage neben der Fachlogik, prüft sie nur einer der Wege, und Tests müssen den ganzen Server starten, um sie zu erreichen.

**Entscheidung:**

- **API-First:** Fachliche Daten und Aktionen gibt es nur über die versionierte API (REST `/api/v1` und WebSocket, → ADR-005). Shell, Views und Dritte nutzen dieselbe API; die Shell hat keinen eigenen Weg in den Core. Ausnahmen sind statische Dateien (Shell mit Import Map, `/vendor`, Addon-Dateien) und Downloads (CSV, Backup, Snapshot der Historie).
- **Drei Schichten im Core** (`packages/core`):
  - **Routen** (`server/routes/`, ebenso Handler des WebSockets und des Addon-RPC in `core-methods.ts`): nur HTTP bzw. Protokoll, also Schema, `config.scope` bzw. `config.grant`, Parameter lesen, einen Dienst aufrufen, Status und Header setzen. Kein SQL, keine Fachregeln, kein Ablauf über mehrere Dienste.
  - **Dienste:** die gesamte Fachlogik, auch Abläufe über mehrere Repositories und das Senden von Ereignissen. Rückgabe als Rohwert, Fehler als `HttpError` (→ ADR-021). Die Stufe der Anfrage prüft das Auth-Plugin vor der Route (→ ADR-020); Dienste prüfen fachliche Zugehörigkeit (z. B. eigene Favoriten, eigene Sitzungen) anhand des übergebenen Benutzers.
  - **Repositories** (`*-repo.ts`, auch die bestehenden `*Store`-Klassen über SQLite): ausschließlich SQL über `node:sqlite` und die Umwandlung zwischen Zeile und Objekt, ohne Fachlogik (→ ADR-019).
- Ausnahme: Migrationen mit `up(db)` dürfen SQL und Umwandlung in einer Datei mischen (→ ADR-019).

**Umsetzungsnotiz (2026-12-20):** Eine Route darf ein Repository direkt aufrufen, wenn sie nur liest oder ohne Regel speichert (z. B. `ctx.auth.sessions.list`, `ctx.auth.tokens.list`/`create`, `ctx.settings` für die Reihenfolge des Dashboards); ein Dienst, der nur durchreicht, entfällt. Ebenso darf eine Route Änderungen mit dem Urheber aus der Anfrage loggen (`by`, → ADR-020, ADR-022). Sobald eine Regel dazukommt, gehört der Aufruf in einen Dienst.

**Konsequenzen:**

- Fachregeln lassen sich als Unit-Test des Dienstes mit einem Repository auf einer Test-Datenbank prüfen; Routen-Tests über `startTestCore` + `inject` prüfen nur noch Schema, Stufe und Statuscodes (→ ADR-028).
- Secrets bleiben im Core; Views bekommen Settings ohne Secrets (→ ADR-020).
- Jede Abweichung von der Schichtentrennung ist ein Fehler. Die Abweichungen von Stand 0.11.0 sind seit dem 2026-12-20 behoben: Die Fachlogik der Routen `favorites.ts`, `devices.ts`, `sessions.ts`, `auth.ts` (Token widerrufen), `backup.ts` und `views.ts` liegt in Diensten (`FavoriteService`, `AssetService.updateDevice`, `AuthService`, `BackupService`, `ViewService`); das SQL von `backup/config-export.ts`, `backup/users-export.ts`, `history/import.ts` und `assets/node-ids.ts` liegt in den Repositories der jeweiligen Tabellen.

ADR-036: reserviert für das Docker-Image (Plan 3).

## ADR-037: Ausblick der Strategien

**Status:** Akzeptiert (2026-12-29, ergänzt am 2026-12-23 und 2027-01-01)
**Datum:** 2026-12-22

**Kontext:**
Das Popup „Verhalten im Modus Smart“ in „Favoriten & Aktiv“ soll zeigen, wann ein Verbraucher bzw. Speicher in den nächsten 24 h voraussichtlich läuft. Nur die Strategien kennen ihre geplanten Zeiten (Sollzeiten, Ladeplan, Preisgrenze); `strategy.evaluate` liefert aber nur die Vorgabe für jetzt und läuft in jedem Regelzyklus. Mehr Arbeit im Zyklus oder eine Pflichtmethode würden die Regelung belasten bzw. installierte Addons brechen (→ ADR-005, ADR-015).

**Entscheidung:**

- Strategien können eine optionale Methode `Strategy.outlook(target, image, now, ctx)` anbieten (RPC `strategy.outlook`). Sie liefert `{ slots, note }`: geplante Zeiten im Format der Vorgaben (`kind` wie `Directive`, `value` bei `min-power` bzw. `battery-mode`) und einen Hinweis ohne Zeitplan.
- Der Core ruft sie nur auf Abruf auf (`GET /api/v1/assets/:id/outlook`), nie im Regelzyklus, für die Strategien mit aktivem Ziel auf dem Gerät parallel, mit Timeout 2 s (`realFloor` wie `evaluate`), mit dem letzten Abbild des Regelzyklus, und hält das Ergebnis 30 s je Gerät vor. Die Reihenfolge folgt `control.strategyOrder`.
- Der Core prüft die Antwort gegen `StrategyOutlook` und schneidet die Zeiten auf die nächsten 24 h. Zustände: `ok`, `none` (Strategie ohne `outlook`: RPC-Fehler `unknown-method`, auch von älteren Runtimes; kein Log) und `failed` (Timeout, Fehler, ungültige Antwort; Warnung höchstens einmal je Strategie und Minute).
- Der Ausblick ist eine Erklärung, keine Zusage: Die Regelung entscheidet jeden Zyklus neu, Modi, Grenzen und Schutzzeiten gehen vor. Den PV-Überschuss sagt der Core nicht voraus; das Popup nennt nur die Einschaltschwelle.
- (ergänzt am 2026-12-23) `strategy.outlook` rechnet aus `target.config`; der Laufzustand ist Eingabe, die Methode ändert keinen Zustand der Planung. Der Core ruft sie auch mit Entwürfen auf: `POST /api/v1/assets/:id/outlook/preview` (Scope und Freigabe wie beim Speichern eines Ziels, ohne Cache, unabhängig von „Schalten erlauben“). Ohne Erlaubnis bekommt die Strategie dabei eine Kopie des Abbilds, in der das Gerät so steht, wie es mit Erlaubnis stünde; diese Kopie erreicht nie `evaluate`, die Verteilung oder Geräte. `AssetOutlook` liefert dazu Preise, PV-Prognose und die erwartete Leistung, `StrategyOutlook` optional `deadline`. Der Cache von `GET …/outlook` wird beim Speichern eines Ziels geleert.
- (ergänzt am 2027-01-01) `StrategyOutlook` hat das optionale Feld `storage` für Ziele vom Typ `storage`: den geplanten Ladestand als Punkte und die Kennzahlen des Plans. Der Core prüft es mit dem Rest der Antwort und schneidet die Punkte auf die nächsten 24 h; er rechnet keinen eigenen Ladestand. Strategien ohne das Feld verhalten sich unverändert. Auch die Kurve ist eine Erklärung und keine Zusage: Weicht die Regelung vom Plan ab oder pausiert sie, nennt das Popup zuerst deren Grund.

**Konsequenzen:**

- Ältere Addons ohne `outlook` bleiben gültig und erscheinen mit „Kein Zeitplan“; eine ausgefallene Strategie zeigt „Ausblick gerade nicht verfügbar“, ohne den Rest des Popups zu stören.
- Der Regelzyklus bleibt unverändert; der Core merkt sich nur das Abbild des letzten Zyklus.
- Strategien sind selbst dafür verantwortlich, dass ihr Ausblick zu ihren Vorgaben passt; die mitgelieferten Strategien leiten ihn aus demselben Plan ab.
- (ergänzt am 2026-12-23) Ein Ausblick aus dem letzten Zyklus reicht nicht mehr; Addons mit `outlook` prüfen, ob die Config wirkt.

---

## ADR-038: Diagnose-Log und Log-Level zur Laufzeit

**Status:** Akzeptiert (2026-12-29, ergänzt am 2027-01-01)
**Datum:** 2026-12-23

**Kontext:**
Bevor der Schattenbetrieb (`dryRun`) zum ersten Mal ausgeschaltet wird, soll sich lückenlos nachvollziehen lassen, was voltgate entscheidet und an die Geräte sendet bzw. senden würde. Bisher standen erfolgreiche Befehle in keiner Quelle, die Regelung hatte keine `debug`-Zeile, der vollständige Zyklus lag nur 24 h im RAM (Entscheidungs-Log), der Log-Level war nur über `config.json` und einen Neustart einstellbar, und journald bekam jede Zeile mit Priorität `info`. Auf dem Pi ist das Journal persistent und auf 4 GiB begrenzt; voltgate schreibt bei `info` rund 2,7 MB je Tag.

**Entscheidung:**

1. **Vollständige Spur im Text-Log (journald), kein neuer Speicher.** Das Entscheidungs-Log bleibt unverändert 24 h im RAM; bei `debug` (seit 2027-01-01 rund 3 MB je Tag, vorher rund 15 MB) reicht das Journal für Monate.
2. **Befehle zentral in `DeviceManager.command`** mit Pflichtangabe des Ursprungs (`source`: `control`, `api`, `shutdown`; bei der API `by`). Geloggt werden `debug "command sent"`, `info "command confirmed"` (mit `ms`) und `warn "command failed"` (mit `code`, `error`), auch Abweisungen vor dem Senden. Argumente erscheinen als einzelne Felder nur mit geprüften Namen (`^[A-Za-z][A-Za-z0-9_]{0,39}$`, Kollisionen mit festen Feldern als `arg.<name>`); alle übrigen zusammen als JSON in `args`, jeder Wert höchstens 200 Zeichen. So kann ein Client mit `control` über Namen keine Logzeilen fälschen.
3. **Schattenbetrieb: dieselben Schritte, loggen statt senden.** Die Vorschau vergleicht das Ziel jedes Verbrauchers bzw. Speichers mit dem **gemeldeten** Gerätezustand (nicht mit dem simulierten Zustand der Regelung) und loggt die Befehle, die gesendet würden, als `info "command skipped"` mit `dryRun=true`, auch die Rückkehr nicht geführter Speicher auf `normal`. Eine Zeile entsteht nur, wenn sich die Befehlsfolge eines Geräts gegenüber dem letzten Zyklus ändert; die Sperre nach Modus und Handschaltung gilt auch hier.
4. **Zyklus bei `debug`** (geändert am 2027-01-01): je Zyklus eine Zeile `cycle` (Eingangswerte, Verbrauch, gemeldete Speichermodi). `directive`, `decision` und `battery decision` nur, wenn sich Vorgabe, Aktion, Modus oder Begründung ändern, sowie vollständig beim Beginn und alle 15 min (`full=true`). Reine Zahlen in Begründungen zählen nicht als Wechsel. Alle Zeilen sind über `cycle=<n>` verbunden; es gilt die letzte Zeile davor. Bei `info` entstehen keine Kosten.
5. **Log-Level zur Laufzeit** im Settings-Schlüssel `diagnostics.logLevel = { level, until }`: „Info“, „Debug für 24 h“, „Debug für 7 Tage“, „Debug dauerhaft“ (nur Admins, `GET`/`PUT /api/v1/system/log-level`). Der Wert übersteht einen Neustart und fällt nach Ablauf mit einer Logzeile auf `info` zurück. Nicht unter `system.`, damit ein „Debug dauerhaft“ nicht über ein Backup auf eine andere Anlage wandert. `logLevel` in `config.json` bzw. `--log-level` ist die Untergrenze (`forced`); ein `PUT` wird dann gespeichert und wirkt, sobald die Untergrenze entfällt.
6. **RPC-Ereignis `log.level`** vom Core an laufende Worker; `init.logLevel` ist der wirksame Level beim Start. Der Filter bleibt im Worker.
7. **Ring der Systemseite nur ab `info`;** `debug` steht nur im Journal, der Dialog „Logs“ weist darauf hin.
8. **journald-Präfix** `<7>`/`<6>`/`<4>`/`<3>` je Level, nur wenn stdout bzw. stderr wirklich am Journal hängen (`JOURNAL_STREAM` passt zu `dev:ino` von fd 1 bzw. 2, `sd-daemon(3)`), für Core und Updater. `journalctl -p warning` zeigt damit genau `warn` und `error`.
9. **Journal-Download:** `voltgate.service` bekommt `SupplementaryGroups=systemd-journal`; `GET /api/v1/system/journal?range=today|24h|7d` (nur Admin) startet `journalctl -u voltgate -u voltgate-update` mit festen Argumenten und streamt gzip. Scheitert `journalctl` ohne Ausgabe, gibt es 503 `journal-unavailable` statt einer leeren Datei.
10. **Wiederholte Warnungen nur beim Wechsel:** `circuit limit exceeded` (Gegenmeldung `info "circuit limit ok"`) und `datapoint invalid` (Gegenmeldung `info "datapoint valid again"`). Beginn und Ende des Netzladens stehen bei `info` mit Grund und Energie (`grid charging started`/`finished`, ergänzt am 2027-01-01).

**Konsequenzen:**

- Jeder Befehl an ein Gerät ist bei `info` im Journal; im Schattenbetrieb lässt sich Zeile für Zeile mit dem bisherigen System vergleichen.
- Der Dienst darf das gesamte System-Journal lesen, auch das anderer Dienste. Ausnutzbar ist das nur mit Codeausführung im voltgate-Prozess, die ohnehin `secret.key` und die Datenbanken erreicht; die Route hat keine freien Argumente und ist nur für Admins.
- Addons übernehmen den Level zur Laufzeit erst nach einem Neubau mit dem neuen SDK (die Worker-Laufzeit steckt im Bundle), ältere beim nächsten Start. Ältere Worker ignorieren das unbekannte Ereignis; `engines.voltgate` bleibt.
- Neue API: `GET`/`PUT /api/v1/system/log-level`, `GET /api/v1/system/journal`, RPC-Ereignis `log.level`, Fehlercodes `log-duration-required` (422) und `journal-unavailable` (503).

---

## ADR-039: Halten am Speicher

**Status:** Akzeptiert (2026-12-29, ergänzt am 2026-12-28 und 2027-01-01)
**Datum:** 2026-12-25

**Kontext:**
„Speicher halten, solange die Wallbox lädt“ stand bisher als Liste `holdWhile` in der Strategie `battery` und als `exclude` in der Strategie `forecast`. Die Regel beschreibt aber das Haus („dieses Gerät nie aus dem Speicher“), nicht eine Strategie: Sie wirkte nur, solange die Strategie aktiv war, hing an der Reihenfolge der Strategien und fehlte beim reinen PV-Überschussladen. ADR-015 setzt jeden Speicher, den keine aktive Strategie führt, auf `normal`.

**Entscheidung:**

- Die Liste „Halten, solange läuft“ steht je Speicher in seinen Settings (`StorageSettings.holdWhile`, IDs von Verbrauchern). Bei mehreren Speichern trägt man die Verbraucher an jedem ein.
- Der Core wertet sie in jedem Zyklus aus, auch ohne führende Strategie. Läuft ein Verbraucher aus der Liste, wird aus `normal` (Basis ohne Strategie bzw. Vorgabe `normal` einer Strategie) `hold`; `charge` und `hold` einer Strategie bleiben (`charge` entlädt nicht). Darf der Speicher wegen einer Grenze nicht aus dem Netz laden (→ ADR-015), zählt eine Vorgabe `charge` wie `normal`; läuft ein Verbraucher der Liste, wird daraus `hold` (ergänzt am 2027-01-01).
- „Läuft“: Eine Wallbox meldet `charger@1/status = charging` mit Qualität `good`; andere Verbraucher bei gemessener Leistung > 100 W (`good`), ohne Messwert gilt der Schaltzustand der Regelung `on === true`. Nicht erreichbar heißt „läuft nicht“. Das gilt auch für Verbraucher ohne „Schalten erlauben“.
- Höchstdauer (ergänzt am 2026-12-28): Ohne Messwert zählt ein Verbraucher höchstens 12 h nach dem Einschalten als laufend (`HOLD_MAX_MS`), danach erst wieder nach dem nächsten Einschalten. Für Verbraucher mit Messwert oder Ladestatus gibt es keine Höchstdauer.
- Nach dem Stopp des letzten Verbrauchers hält der Speicher noch fest 60 s (`HOLD_AFTER_MS`); läuft in dieser Zeit wieder einer an, bleibt `hold` ohne Unterbrechung. Der Zeitpunkt liegt nur im Speicher des Core; nach einem Neustart gibt es keinen Nachlauf.
- Im sicheren Zustand, ohne Netzanschluss, beim Wechsel in den Schattenbetrieb und beim geordneten Beenden gehen alle Speicher auf `normal` wie in ADR-015.

**Konsequenzen:**

- Ein Speicher mit Liste ist während des Haltens (samt Nachlauf) „geführt“: Die Rückkehr auf `normal` nach ADR-015 lässt ihn aus und setzt ihn erst danach zurück.
- Strategien bekommen bei laufendem Verbraucher aus der Liste statt ihrer Vorgabe `normal` ein `hold`; sie brauchen keine eigene Halte-Liste mehr.
- `HOLD_AFTER_MS` und die Leistungsgrenze 100 W gehören zu den festen Schutzgrenzen in `docs/architecture.md`.

## ADR-040: Benachrichtigungen: Regeln im Core, Zustellung im Addon

**Status:** Akzeptiert (2026-12-30)
**Datum:** 2026-12-30

**Kontext:**
Ob „Waschmaschine fertig“ gemeldet wird, stand bisher als Schalter je Ereignis an jedem Kanal des Addons `notify`, für alle Geräte gleich. „Fertig“ gab es gar nicht: `session.ended` kommt erst beim Ausschalten bzw. Abstecken, und an den Sitzungen hängen Verlauf, CSV und Kosten. Eine Regel „nur einmal“ muss außerdem genau dort zurückgesetzt werden, wo sie gespeichert ist.

**Entscheidung:**

- Der Core erkennt Läufe der Verbraucher und sendet `consumer.started` und `consumer.finished`. `session.started` und `session.ended` behalten ihre Bedeutung.
- Der Core speichert je Gerät und Meldung (`started`, `finished`, `unreachable`, `planMissed`) die Regel `off`, `once` oder `always`. Die Regel beschreibt das Haus, nicht den Versandweg (wie ADR-039). Ohne Einstellung gilt `always` für „Nicht erreichbar“ und „Ladeplan verfehlt“, sonst `off`.
- Der Core entscheidet beim Senden: Ereignisse tragen `assets` (betroffene Geräte) und `notify` (`true`/`false` nach deren Regeln). Ohne `notify` ist ein Ereignis allgemein, darüber entscheidet das Addon.
- Die Zustellung bleibt Sache eines Addons. Es meldet über den RPC `notifications.status`, wie viele Kanäle Meldungen der Geräte annehmen. Der Core kennt weder ID noch Version des Addons (→ ADR-002, ADR-010).
- `once` gilt als verbraucht, sobald eine Meldung gesendet wird und mindestens ein Kanal sie annimmt. Den Versand (Ruhezeit, erneuter Versuch) verantwortet danach das Addon.
- Scheitert die Entscheidung, gilt `notify = true`: lieber eine Meldung zu viel.
- Rechte: „Gestartet“ und „Fertig“ ändert jeder angemeldete Benutzer an jedem Verbraucher, alles andere nur die Stufe `admin` (→ ADR-020). „Darf schalten“ passt hier nicht: Eine Waschmaschine, die voltgate nicht schaltet, ließe sich nie freigeben.
- Abweichung von ADR-035: Die Route `PUT /api/v1/assets/:id/notifications/rules/:kind` hat Scope `read`, die Stufe prüft der Dienst, weil sie vom Pfad-Parameter `kind` abhängt.

**Konsequenzen:**

- Regeln stehen im Backup und verschwinden mit dem Gerät (Tabelle `asset_notifications`).
- Ein Addon, das `notify` nicht auswertet, bekommt weiter alle Ereignisse und verhält sich wie bisher.
- Eine Ausnahme kennt der Core beim Namen: `strategy-plan.plan.missed` des mitgelieferten Addons gehört zur Regel `planMissed`.
- Wie lange ein Gerät ruhig sein muss, bis es als fertig gilt, ist je Gerät einstellbar; die übrigen Grenzen der Erkennung stehen in `docs/architecture.md`.

---

## ADR-041: HTTPS im Heimnetz mit eigenem Stammzertifikat

**Status:** Akzeptiert (2026-12-31)
**Datum:** 2026-12-31

**Kontext:**
voltgate läuft im Heimnetz über HTTP; Passwort und Sitzung gehen unverschlüsselt durchs Netz. Öffentliche Zertifikate gibt es nur für öffentliche Domains, nicht für `voltgate.local`, und der Name einer eigenen Domain ließe sich ohne Internet unter Umständen nicht auflösen. Der Zugriff soll aber nie vom Internet abhängen. `https` in `config.json` stellt den einzigen Port um und verlangt ein selbst beschafftes Zertifikat.

**Entscheidung:**

- Der Core erzeugt auf Wunsch eines Admins ein eigenes Stammzertifikat und damit ein Serverzertifikat für `<hostname>.local`. HTTPS läuft auf einem zweiten Port (443, `httpsPort` in `config.json`) mit denselben Routen, HTTP bleibt daneben erreichbar. Ab Werk ist HTTPS aus.
- Das Stammzertifikat gilt per Name Constraints (kritisch) nur für diesen Namen und, wie RFC 5280 es vorsieht, dessen Subdomains; alle IPv4- und IPv6-Adressen sind ausgeschlossen. Am Mac vertraut die Anleitung ihm nur für SSL. Ein gestohlener Schlüssel kann damit nur voltgate nachahmen. HTTPS über die IP-Adresse gibt es deshalb nicht, der Weg über die IP bleibt HTTP.
- Der private Schlüssel des Stammzertifikats liegt nur unter `<dataDir>/tls/` (0600, Ordner 0700). Er steht nie in Backup, Log, Fehlertext oder Antwort. Nach dem Verlust der Daten entsteht ein neues Stammzertifikat, und die Geräte werden neu eingerichtet.
- Ein neues Stammzertifikat entsteht nur durch eine Aktion des Admins, nie von selbst, auch nicht nach einer Umbenennung oder bei einer defekten Datei. Das Serverzertifikat erneuert der Core selbst, im laufenden Betrieb.
- Zertifikat, Fingerabdruck, Name und Anleitung sind ohne Anmeldung lesbar (`public`): Sie sind nicht geheim, und ein Login dafür ginge gerade noch über HTTP.
- Über HTTPS gilt nur das Cookie `__Host-voltgate_session` (`Secure`), über HTTP nur `voltgate_session`. Ein über HTTP gesetztes Cookie meldet nie über HTTPS an. Über HTTPS verlangt die Origin-Prüfung auch das Protokoll `https:`, sonst könnte eine im Netz veränderte HTTP-Seite über HTTPS schreiben.
- Der Server leitet nicht um. Die Shell wechselt nur auf Geräten, die dem Zertifikat vertrauen, von `http://<name>` zu HTTPS. Kein HSTS (wie ADR-023).
- Die Zertifikate schreibt eigener Code mit `node:crypto` statt einer Bibliothek: zwei feste Formen, keine neue Abhängigkeit. Der Code liest keine fremden Zertifikate ein.
- Ein Fehler bei HTTPS (Port belegt, Datei defekt) hält weder Start noch Regelung noch HTTP auf.
- `https` in `config.json` (eigenes Zertifikat) behält seine Bedeutung und schaltet die Automatik ab.

**Verworfen:**

- _Öffentliches Zertifikat über eine eigene Domain:_ Namensauflösung und Erneuerung hängen am Internet.
- _IP-Adresse im Zertifikat:_ Eine neue Adresse des Pi würde die Einrichtung aller Geräte ungültig machen; alle privaten Adressen zu erlauben, ließe einen gestohlenen Schlüssel auch andere Geräte im Heimnetz nachahmen.
- _Stammzertifikat im Backup:_ Die Backup-Datei wäre ein Weg, sich als voltgate auszugeben.
- _Umleitung oder HSTS durch den Server:_ Geräte ohne Zertifikat wären ausgesperrt.
- _`@peculiar/x509`:_ 18 Pakete und ein globales Polyfill für zwei feste Zertifikate.

**Konsequenzen:**

- Jedes Gerät braucht einmal eine Einrichtung von Hand; kein Betriebssystem erlaubt das einer Webseite allein.
- Der erste Download läuft über HTTP. Gegen ein untergeschobenes Zertifikat hilft nur der Vergleich des Fingerabdrucks; Anleitung und Karte zeigen ihn.
- HTTP und HTTPS sind für den Browser getrennte Seiten: Anmeldung und Ansichtseinstellungen gelten je Seite.
- Wer `https` in `config.json` nutzt, meldet sich nach dem Update einmal neu an.
- Ergänzt am 2026-12-31: ADR-020 (Cookie je Protokoll, Origin-Prüfung mit Protokoll), ADR-023 (Verweis bei „Kein HSTS“) und ADR-024 (Port 443, Ordner `tls/`).

---

## ADR-042: Einspeisevergütung am Netzanschluss

**Status:** Vorgeschlagen
**Datum:** 2027-01-02

**Kontext:**
Die Übersicht zeigte beim Einspeisen den Bezugspreis des Stromtarifs. Die Vergütung zahlt aber der Netzbetreiber, unabhängig vom Stromanbieter, und ihr Satz gilt meist viele Jahre.

**Entscheidung:**

- Die Vergütung gehört zum Netzanschluss des Hauses (`HouseInfo.feedIn`), als Liste von Sätzen in ct/kWh mit „gültig ab“. Der erste Satz gilt von Anfang an, weitere ab Beginn eines Tages in der Zeitzone des Hauses.
- `tariff.prices@1` ist der Preis für den Bezug und gilt nie für die Einspeisung.
- Den Erlös berechnet der Core beim Abruf aus der Einspeisung je Tag und dem Satz dieses Tages. Gespeichert wird er nicht.
- Ohne Satz gibt es weder Preis noch Erlös, nie einen Ersatzwert.
- Regelung und Strategien nutzen die Vergütung nicht.

**Verworfen:**

- _Addon mit eigener Capability:_ Für einen festen Satz wären Addon und Gerät nur eine Hülle um eine Zahl. Für laufend wechselnde Preise (Direktvermarktung) bleibt der Weg offen.
- _Erlös täglich speichern wie die Kosten:_ Ein Tippfehler ließe sich nicht korrigieren, und vergangene Tage blieben ohne Erlös.

**Konsequenzen:**

- Eine Änderung an einem Satz ändert den angezeigten Erlös aller Tage, für die er gilt.
- Zeiten mit negativen Börsenpreisen zieht voltgate nicht ab; die Oberfläche weist darauf hin.

---

## Template für neue ADRs

```markdown
## ADR-XXX: [Titel]

**Status:** Vorgeschlagen | Akzeptiert | Abgelehnt | Ersetzt durch ADR-XXX
**Datum:** YYYY-MM-DD

**Kontext:**
[Warum ist diese Entscheidung notwendig?]

**Entscheidung:**
[Was wurde entschieden?]

**Konsequenzen:**
[Welche Auswirkungen hat diese Entscheidung?]
```
