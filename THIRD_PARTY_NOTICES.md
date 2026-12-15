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

- **tapo** (Rust-Crate) 0.13.0, Commit `cc9c85ab33397d388f7d0ba7db25eca1d35ad97b`,
  github.com/mihai-dinculescu/tapo, Copyright (c) 2022-2025 Mihai Dinculescu, MIT:
  TPAP (SPAKE2+, AES-CCM, Passwort-Varianten) portiert nach `addons/tapo/src/tpap/`; die Testvektoren
  in `addons/tapo/test/tpap-vectors.test.ts` stammen aus dem Crate
- **tapo** (Go) v1.1.0, github.com/insomniacslk/tapo, Copyright (c) 2023 Andrea Barberio, MIT:
  KLAP-Protokoll, über `evcc-addon-switches-tapo` portiert nach `addons/tapo/src/klap.ts`
- **evcc**, github.com/evcc-io/evcc, Copyright (c) evcc.io (andig, naltatis, premultiply), MIT: Ablauf der Shelly-Anbindung
  (`meter/shelly/*`, `charger/shelly.go`) als Vorlage für `addons/shelly/` (Erkennung über `/shelly`,
  Gen1/Gen2+, Digest-Auth, Wattminuten); kein Code übernommen. Außerdem Vorlage für
  `addons/lg-ess/` (`meter/lgpcs`: Feldnamen von Home 8/10 und Home 15, Vorzeichen, Neuanmeldung bei
  HTTP 405, `backup_soc`-Steuerung mit Weck-Workaround, Firmware-Grenze 7430) und für die
  Neuverbindung von `addons/tibber/src/live.ts` (`meter/tibber-pulse.go`: Backoff 30 s bis 10 min);
  kein Code übernommen
- **evcc-addons** (MIT): Paketierung (nfpm, systemd-Units, Maintainer-Skripte,
  Path-Unit mit Root-Updater, `takeRequest`, `checkPackage` mit `simulateInstall`) als Vorlage für
  `packaging/`, `packages/updater/` und `packages/core/src/platform/`
- **pyess**, github.com/gluap/pyess, Copyright (c) 2019-2020 Paul Görgen, MIT: Endpunkte und Ablauf der
  lokalen LG-ESS-Schnittstelle (Anmeldung, `essinfo/home`, `setting/systeminfo`, mDNS
  `_pmsctrl._tcp`) als Vorlage für `addons/lg-ess/`; kein Code übernommen

Weitere Quellen ohne übernommenen Code:

- **minisign**, github.com/jedisct1/minisign, ISC: Format der Schlüssel und Signaturen (`ED`,
  Ed25519 über BLAKE2b-512) für den eigenen Verifier `packages/sdk/src/internal/minisign.ts` und den
  Test-Signierer `scripts/lib/minisign-sign.mjs`; die Test-Fixtures in `packaging/test/fixtures/`
  hat das minisign-Tool erzeugt
- **Node.js release-keys**, github.com/nodejs/release-keys: Keyring
  `packaging/node-keys/pubring.kbx` zum Prüfen von `SHASUMS256.txt.sig`
- Werkzeuge nur zum Bauen, nicht Teil der Auslieferung: nfpm (goreleaser/nfpm, MIT) und minisign
  (Docker-Image jedisct1/minisign, ISC)

- **go-eCharger-API-v2**, github.com/goecharger/go-eCharger-API-v2 (Dokumentation des Herstellers,
  ohne Lizenzangabe): Grundlage von `addons/goe/`; der go-e-Treiber von evcc wurde nicht verwendet
- **ha-tibber-pulse-local**, github.com/marq24/ha-tibber-pulse-local, Apache-2.0: Endpunkte der
  Pulse-Bridge (`/data.json`, `/node_data.json`) und die Anleitung zum Freischalten des Webservers
  (in eigenen Worten im Gerätetyp `tibber-pulse-local`)
- **libsml-testing**, github.com/devZer0/libsml-testing (Sammlung von SML-Mitschnitten realer
  Zähler zum Testen von Parsern, ohne Lizenzangabe): drei Rahmen als Testdaten in
  `addons/tibber/test/sml-dumps.ts`; nicht Teil der Auslieferung
