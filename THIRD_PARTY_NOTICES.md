# Third-Party Notices

voltgate bündelt Software Dritter in `main.mjs` (Core), in die Shell (`public/assets/*.js`) und in
mitgelieferte Addons (`addons/<id>/worker.mjs`, z. B. `@noble/curves` in `tapo`).
Die Liste unten nennt diese Pakete mit ihrer Lizenz; die Lizenztexte stehen am Ende der Bundles
(`legalComments: "eof"`). Das Debian-Paket legt diese Datei, `LICENSE` und `NOTICE` unter
`/usr/share/doc/voltgate/` ab.

## Node.js-Laufzeit

Das Debian-Paket enthält die offizielle Node.js-Binärdatei (`/opt/voltgate/node/bin/node`, Version in
`packaging/node-version.json`) von nodejs.org, MIT, Copyright Node.js contributors. Node.js bündelt
weitere Bibliotheken (u. a. V8, libuv, OpenSSL, ICU, zlib, llhttp, nghttp2) unter eigenen Lizenzen;
deren vollständige Texte stehen in der `LICENSE` von Node.js, die unter
`/usr/share/doc/voltgate/node-LICENSE` mitgeliefert wird.

## BSD-3-Clause

- @lit/reactive-element 2.1.2
- fast-uri 3.1.9
- fast-uri 4.2.4
- light-my-request 6.8.4
- lit 3.3.3
- lit-element 4.2.2
- lit-html 3.3.3
- secure-json-parse 4.1.1

## BlueOak-1.0.0

- glob 14.0.9

## ISC

- fastq 1.20.3
- inherits 2.0.4
- once 1.4.0
- semver 7.8.6
- setprototypeof 1.2.0
- wrappy 1.0.2
- yaml 2.9.1

## MIT

- @fastify/accept-negotiator 2.1.3
- @fastify/ajv-compiler 4.0.9
- @fastify/cookie 11.1.5
- @fastify/deepmerge 3.2.4
- @fastify/error 4.3.0
- @fastify/fast-json-stringify-compiler 5.2.0
- @fastify/forwarded 3.1.2
- @fastify/merge-json-schemas 0.2.2
- @fastify/proxy-addr 5.1.3
- @fastify/send 4.2.1
- @fastify/static 11.0.0
- @fastify/swagger 9.10.0
- @fastify/type-provider-typebox 6.3.1
- @fastify/websocket 11.3.8
- @leichtgewicht/ip-codec 2.0.5
- @lukeed/ms 2.0.2
- @noble/curves 2.5.0
- @noble/hashes 2.5.0
- @pinojs/redact 0.4.0
- abstract-logging 2.0.1
- ajv 8.20.0
- ajv-formats 3.0.1
- atomic-sleep 1.0.0
- avvio 9.3.1
- bonjour-service 1.4.4
- content-disposition 3.1.0
- cookie 2.0.2
- debug 4.4.3
- depd 2.0.0
- dequal 2.0.3
- dns-packet 5.6.1
- duplexify 4.1.3
- end-of-stream 1.4.5
- escape-html 1.0.3
- fast-decode-uri-component 1.0.1
- fast-deep-equal 3.1.3
- fast-json-stringify 7.4.1
- fast-querystring 1.1.2
- fastify 5.12.9
- fastify-plugin 6.0.1
- find-my-way 9.10.2
- http-errors 2.0.1
- ipaddr.js 2.5.0
- json-schema-ref-resolver 3.0.1
- json-schema-resolver 3.0.0
- json-schema-traverse 1.0.0
- mime 3.0.0
- ms 2.1.3
- multicast-dns 7.2.5
- on-exit-leak-free 2.1.2
- pino 10.4.0
- pino-std-serializers 7.1.0
- process-warning 5.1.1
- quick-format-unescaped 4.0.4
- readable-stream 3.6.2
- ret 0.5.1
- reusify 1.1.0
- rfdc 1.4.1
- safe-buffer 5.2.1
- safe-regex2 5.1.2
- safe-stable-stringify 2.5.0
- set-cookie-parser 4.1.0
- sonic-boom 4.2.1
- statuses 2.0.2
- stream-shift 1.0.3
- string_decoder 1.4.0
- thread-stream 4.2.1
- thunky 1.1.0
- toad-cache 3.7.4
- toidentifier 1.0.1
- typebox 1.4.9
- util-deprecate 1.0.2
- ws 8.23.2

## Portierter Code und Vorlagen

Diese Projekte stehen unter der MIT-Lizenz; ihr Code wurde portiert bzw. diente als Vorlage.

- **evcc-addons** (MIT): Paketierung (nfpm, systemd-Units, Maintainer-Skripte,
  Path-Unit mit Root-Updater, `takeRequest`, `checkPackage` mit `simulateInstall`) als Vorlage für
  `packaging/`, `packages/updater/` und `packages/core/src/platform/`

Weitere Quellen ohne übernommenen Code:

- **minisign**, github.com/jedisct1/minisign, ISC: Format der Schlüssel und Signaturen (`ED`,
  Ed25519 über BLAKE2b-512) für den eigenen Verifier `packages/sdk/src/internal/minisign.ts` und den
  Test-Signierer `scripts/lib/minisign-sign.mjs`; die Test-Fixtures in `packaging/test/fixtures/`
  hat das minisign-Tool erzeugt
- **Node.js release-keys**, github.com/nodejs/release-keys: Keyring
  `packaging/node-keys/pubring.kbx` zum Prüfen von `SHASUMS256.txt.sig`
- **NOAA Solar Calculator** (Global Monitoring Laboratory, gml.noaa.gov/grad/solcalc/), gemeinfrei
  als Werk der US-Regierung: Formeln für Sonnenauf- und -untergang in `packages/sdk/src/sun.ts`

- Werkzeuge nur zum Bauen, nicht Teil der Auslieferung: nfpm (goreleaser/nfpm, MIT) und minisign
  (Docker-Image jedisct1/minisign, ISC)

Die Vorlagen der Geräte-Addons (Shelly, Tapo, go-e, LG ESS, Tibber) stehen in
`THIRD_PARTY_NOTICES.md` des Repos `voltgate-addons`.

## Daten und Dienste

- **tz database** (IANA, `zone.tab`), gemeinfrei: Ländercodes, Koordinaten und Zonen in
  `packages/shell/src/pages/house/zones.ts`, erzeugt mit `scripts/gen-zones.mjs`
- **OpenStreetMap**: Kartenkacheln unter Haus › Standort (Standard `tileUrl`), Kartendaten
  © OpenStreetMap-Mitwirkende, verfügbar unter der Open Database License (ODbL), siehe
  openstreetmap.org/copyright; die Karte zeigt die Attribution immer an. Es werden keine Daten
  gespeichert oder weitergegeben.
- **Nominatim** (nominatim.openstreetmap.org, Standard `geocodeUrl`): Adresssuche über den Core nach
  der Nutzungsrichtlinie (eigener User-Agent, höchstens eine Anfrage je Sekunde, Cache, keine
  Autovervollständigung); Ergebnisse © OpenStreetMap-Mitwirkende (ODbL)
