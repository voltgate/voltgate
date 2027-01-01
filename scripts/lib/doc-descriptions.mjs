// Deutsche Beschreibungen für die Referenz in docs/addon-development.md (scripts/gen-docs.mjs).
// Jedes Schemafeld braucht genau einen Eintrag; fehlt einer oder ist einer übrig, bricht gen-docs ab.
const DATAPOINT = "capabilities[].datapoints[]";

export const DESCRIPTIONS = {
  manifest: {
    id: "Eindeutige ID, auch Namensraum der i18n-Schlüssel und Präfix der Elemente und Ereignisse",
    version: "Version nach SemVer, Vorabversionen wie `1.2.0-beta.1` für den Kanal `beta`",
    license:
      "SPDX-Ausdruck, z. B. `Apache-2.0`; der Katalog verlangt eine OSI-Lizenz und warnt bei Copyleft (`W103`)",
    name: "Anzeigename",
    description: "Kurzbeschreibung für Liste und Marketplace",
    engines: "Kompatibilität",
    "engines.voltgate": "Bereich der Plattform-API, z. B. `^1.0.0-beta.14`; sonst `incompatible`",
    categories: "Art des Addons, bestimmt Filter und erlaubte Berechtigungen im Katalog",
    dependencies: "Andere Addons mit Versionsbereich; werden mitinstalliert und zuerst gestartet",
    permissions:
      "`network` ist nur eine Angabe; `history`, `upload` und `location` setzt der Core durch (keine Sandbox, siehe Vertrauensmodell)",
    "permissions.network": "Ziele im Netz, z. B. `lan` oder `api.forecast.solar`",
    "permissions.history": "Schreibt in die Historie; Bestätigung beim Aktivieren",
    "permissions.location":
      "Liest Breite und Länge des Hauses über `ctx.location()` (ohne: `null`, die Zeitzone immer); ohne Bestätigung",
    "permissions.upload": "Nimmt Dateien über `POST /api/v1/addons/<id>/uploads` an",
    "permissions.upload.maxMb": "Größte Datei in MB",
    runtime: "`worker` (Standard) oder `process` für einen Sidecar",
    worker: "Gebauter Einstieg, z. B. `dist/worker.mjs`; `voltgate-addon build` setzt ihn",
    process: "Sidecar-Programm für `runtime: process`",
    "process.bin":
      "Programm je Plattform (`linux-arm64`, `linux-x64`, `darwin-arm64`, `darwin-x64`)",
    devices: "Gerätetypen, die Nutzer im Dialog „Gerät hinzufügen“ anlegen",
    "devices[].type": "Typ, eindeutig im Addon, z. B. `tapo-plug`",
    "devices[].name": "Anzeigename des Typs",
    "devices[].description": "Hinweis im Dialog, etwa was im Gerät vorher freizuschalten ist",
    "devices[].recommended": "Im Dialog als „empfohlen“ markiert",
    "devices[].provides":
      "Capabilities, die ein Gerät dieses Typs höchstens liefert (Core, eigene oder einer Abhängigkeit); was die Verbindung wirklich kann, meldet der Test",
    "devices[].replaces":
      "Frühere Typen dieses Addons, die dieser Typ ersetzt; der Core schreibt ihre Verbindungen beim Installieren, beim Update und beim Start um (höchstens 10)",
    "devices[].replaces[].type": "Früherer Typ; kein Typ dieses Manifests, nur einmal ersetzt",
    "devices[].replaces[].provides":
      "Was eine umgeschriebene Verbindung kann (Teilmenge von `provides`), bis ein neuer Test etwas anderes erkennt",
    "devices[].replaces[].config":
      "Werte, die beim Umschreiben die gespeicherte Config überschreiben; nur Felder des Typs, keine `secret`-Felder",
    "devices[].assets":
      "Geräte, die das Formular „Einordnen“ für eine Verbindung dieses Typs vorschlägt (Funktionen in dieser Reihenfolge); jede passt zu `provides` und belegt eigene Capabilities",
    "devices[].config": "Formular für die Gerätekonfiguration",
    "devices[].pollInterval":
      "Abfrageintervall in Sekunden (Hinweis für Alterung und `polledDevice`)",
    "devices[].staleAfter":
      "Sekunden, nach denen Werte als `stale` gelten (Standard 3 × `pollInterval`, ≥ 30)",
    capabilities: "Eigene Capabilities `<addon-id>.<name>@<n>`",
    "capabilities[].id": "ID mit Version, z. B. `tapo.energy@1`",
    "capabilities[].name": "Anzeigename",
    "capabilities[].datapoints": "Datenpunkte",
    [`${DATAPOINT}.key`]: "Schlüssel des Datenpunkts bzw. Arguments",
    [`${DATAPOINT}.type`]: "Werttyp",
    [`${DATAPOINT}.label`]: "Anzeigename",
    [`${DATAPOINT}.unit`]: "Einheit; Leistung immer in W, Energie in Wh",
    [`${DATAPOINT}.optional`]: "Darf fehlen",
    [`${DATAPOINT}.min`]: "Kleinster Wert",
    [`${DATAPOINT}.max`]: "Größter Wert",
    [`${DATAPOINT}.values`]: "Erlaubte Werte für `enum` und `integer`",
    [`${DATAPOINT}.item`]: "Elementtyp für `list`",
    [`${DATAPOINT}.slotKey`]: "Schlüssel des Werts je Zeitfenster für `slots`",
    "capabilities[].commands": "Befehle",
    "capabilities[].commands[].name": "Name des Befehls, z. B. `set`",
    "capabilities[].commands[].label": "Anzeigename",
    "capabilities[].commands[].args": "Argumente, aufgebaut wie Datenpunkte",
    "capabilities[].commands[].confirms":
      "Datenpunkt → Argument: der Core wartet, bis das Gerät diesen Wert meldet",
    strategies: "Strategien, die im Regelzyklus Vorgaben liefern",
    "strategies[].id": "ID, eindeutig im Addon",
    "strategies[].name": "Anzeigename",
    "strategies[].description":
      "Beschreibung über dem Formular der Strategie im Gerätedetail; die Kurzinfo kommt aus `note` des Ausblicks",
    "strategies[].uses":
      "Capabilities, die die Strategie im Abbild braucht (z. B. `tariff.price@1`)",
    "strategies[].targets": "Knotenarten, auf die sie wirkt",
    "strategies[].config": "Formular je Zielknoten",
    "strategies[].config.consumer": "Formular für Verbraucher",
    "strategies[].config.storage": "Formular für Speicher",
    views: "Web Components für Slots der Shell",
    "views[].slot": "Ort in der Shell",
    "views[].module": "Gebautes Modul, z. B. `dist/views/card.js`",
    "views[].element": "Name des Elements, beginnt mit `<addon-id>-`",
    "views[].label": "Titel; Pflicht für `page`",
    "views[].icon":
      "Symbol in der Navigation (`page`): Icon von `voltgate-icon`, Liste `VIEW_ICON_NAMES`",
    "views[].path": "Pfad der Seite unter `#/a/<addon-id>/<path>`",
    "views[].requires": "Ohne diese Capabilities in der Anlage bleibt die View ausgeblendet",
    "views[].order": "Reihenfolge von Seiten und Karten",
    discovery: "Geräte finden für „Gefunden im Netzwerk“",
    "discovery.mdns":
      "mDNS-Service-Typen wie `_shelly._tcp`; Unterstrich erlaubt, Groß- und Kleinschreibung egal. Treffer gehen an `discover.identify`",
    "discovery.scan": "Das Addon sucht selbst (`discover.scan`)",
    settings: "Formular für die Settings des Addons",
    locales: "Sprachen, die ein Sprachpaket (`locale`) unter `i18n/<lang>/` liefert",
  },
  settings: {
    key: "Schlüssel des Werts in den Settings bzw. der Config",
    label: "Beschriftung",
    help: "Hilfetext unter dem Feld",
    group: "ID einer Gruppe aus `groups`",
    advanced: "Eingeklappt unter „Erweitert“",
    required: "Muss gesetzt sein",
    visibleIf:
      "Nur sichtbar, wenn `field` gleich `equals` ist bzw. in `in` liegt (ohne beides: gesetzt)",
  },
  fieldTypes: {
    string:
      "Text; mit `generate` trägt das Formular in ein leeres Feld einen zufälligen Wert ein (`prefix`?: i18n-Schlüssel, übersetzt vorangestellt; `length`: 8–32 Zeichen aus a–z und 0–9) und zeigt „Neu generieren“, z. B. für ntfy-Themen",
    number: "Zahl mit Einheit und Grenzen",
    boolean:
      'Schalter; mit `display: "chip"` ein Chip, aufeinanderfolgende Chips stehen in einer Zeile (z. B. Wochentage)',
    select: "Auswahl; Wert ist `value` der Option",
    secret: 'Verschlüsselt gespeichert, in API-Antworten als `{"set": true}` maskiert',
    host: "Hostname, IPv4 oder IPv6 ohne Schema und Port",
    duration: "Dauer in Sekunden",
    list: "Liste von Texten, Zahlen oder Hosts",
    deviceRef: "Geräte-ID eines Geräts mit der Capability",
    nodeRef:
      "ID eines Geräts bzw. Stromkreises im abgeleiteten Anlagenbaum (mit `multiple` eine Liste); der Core prüft beim Speichern",
  },
  rpc: {
    "core.kv.get": "Wert aus dem KV-Speicher des Addons lesen (`ctx.kv.get`)",
    "core.kv.set": "Wert schreiben, JSON, höchstens 1 MB je Addon (`ctx.kv.set`)",
    "core.kv.delete": "Wert löschen (`ctx.kv.delete`)",
    "core.core.location": "Standort und Zeitzone aus den Systemeinstellungen (`ctx.location()`)",
    "core.history.query":
      "Historie lesen, 15 min oder Tage, höchstens 31 Tage (`ctx.history.query`)",
    "core.history.import":
      '15-Minuten-Energie, Tagesenergie und Sitzungen schreiben (`permissions.history: "write"`); vorhandene Zeilen bleiben, unvollständige Tage wachsen mit den neuen Viertelstunden, schon zur Hälfte aufgezeichnete Sitzungen werden ausgelassen (`ctx.history.import`)',
    "core.events.subscribe": "Abo ersetzen: Namen, `präfix.*` oder `*` (`ctx.events.on`)",
    "core.events.emit":
      "Eigenes Ereignis senden; der Core setzt `<addon-id>.` davor, `assets` = betroffene Geräte (`ctx.events.emit`)",
    "core.notifications.status":
      "Dieses Addon stellt Benachrichtigungen zu und beachtet `notify`; `channels` = so viele Kanäle nehmen Meldungen der Geräte an (`ctx.notifications.status`)",
    "core.i18n.translate": "Texte aller Namensräume in einer Sprache (`ctx.translate`)",
    "addon.http.request": "Anfrage an eine Route aus `routes`",
    "addon.stop": "Geordnet beenden, bevor der Worker endet",
    "addon.device.configure":
      "Gerät anlegen bzw. neu anlegen und starten (auch nach einem Neustart); `provides` = was die Verbindung kann (`ctx.provides`)",
    "addon.device.remove": "Gerät stoppen und vergessen (gelöscht oder deaktiviert)",
    "addon.device.command": "Befehl ausführen; der Core wartet auf den gemeldeten Zustand",
    "addon.device.test":
      "Konfiguration testen, ohne sie zu speichern; `provides` = die des Typs, das Ergebnis nennt in `provides` und `model`, was das Gerät kann, und in `identity` seine feste Kennung",
    "addon.discover.identify":
      "mDNS-Treffer prüfen (`null`: kein passendes Gerät); `type` kommt kleingeschrieben",
    "addon.discover.scan": "Selbst im Netz suchen",
    "addon.strategy.evaluate": "Vorgaben für die aktiven Zielknoten, jeden Zyklus, Timeout 2 s",
    "addon.strategy.outlook":
      "Optional: geplante Zeiten und Kurzinfo eines aktiven oder Entwurfs-Ziels in den nächsten 24 h für das Popup der Übersicht und die Vorschau des Gerätedetails, bei einem Speicher auch der geplante Ladestand (`storage`), auf Abruf, Timeout 2 s; rechnet aus `target.config`, ohne Zustand zu ändern; ohne `Strategy.outlook` `unknown-method`",
    "coreEvents.ready": "Addon gestartet, Routen gemeldet",
    "coreEvents.log": "Logzeile (`ctx.logger`), im Core mit `addon=<id>`",
    "coreEvents.fatal": "Start gescheitert; das Addon endet",
    "coreEvents.datapoints.publish":
      "Neue Werte einer Capability mit Zeitpunkt der Messung (`device.publish`)",
    "coreEvents.device.status":
      "Gerät erreichbar (`ok`) oder nicht (`error`, Werte bekommen Qualität `error`)",
    "coreEvents.device.identity":
      "Feste Kennung des Geräts (`ctx.identity`, nur bei einer Änderung); weicht sie von der gespeicherten ab, sperrt der Core Werte und Befehle",
    "addonEvents.init": "Erste Nachricht nach dem Start: ID, Version, `dataDir`, Settings, Uhr",
    "addonEvents.settings.changed": "Settings wurden gespeichert",
    "addonEvents.upload.received": "Datei liegt unter `dataDir/uploads`",
    "addonEvents.clock.sync": "Aktuelle Zeit der Core-Uhr (auch im Zeitraffer)",
    "addonEvents.event":
      "Ereignis passend zum Abo; `assets` = betroffene Geräte, `notify` = Entscheidung nach deren Regeln (fehlt bei allgemeinen Ereignissen)",
    "addonEvents.log.level":
      "Log-Level des Cores geändert (`info`/`debug`); `ctx.logger.debug` folgt ihm ab diesem SDK",
  },
};
