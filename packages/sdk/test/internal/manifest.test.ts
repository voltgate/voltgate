import { describe, expect, it } from "vitest";
import {
  HttpError,
  isSafeRelativePath,
  missingPackageFiles,
  parseManifest,
  replacedTypes,
} from "../../src/internal/index.js";

function manifest(extra: Record<string, unknown> = {}) {
  return {
    id: "hello",
    version: "1.0.0",
    license: "MIT",
    name: "hello.name",
    description: "hello.description",
    engines: { voltgate: "^1.0.0-beta" },
    categories: ["function"],
    worker: "worker.mjs",
    ...extra,
  };
}

function errorOf(raw: unknown): HttpError {
  try {
    parseManifest(raw);
  } catch (err) {
    if (err instanceof HttpError) return err;
    throw err;
  }
  throw new Error("kein Fehler");
}

describe("parseManifest", () => {
  it("akzeptiert ein gültiges Manifest", () => {
    expect(parseManifest(manifest()).id).toBe("hello");
  });

  it("erlaubt mDNS-Typen mit Unterstrich und Großbuchstaben", () => {
    for (const type of ["_go-e_go-eCharger._tcp", "_-x._tcp", "_shelly._tcp", "_hap._udp"]) {
      expect(parseManifest(manifest({ discovery: { mdns: [type] } })).discovery?.mdns).toEqual([
        type,
      ]);
    }
    const tooLong = `_${"a".repeat(41)}._tcp`;
    for (const type of ["_._tcp", "go-e._tcp", "_a.b._tcp", "_x._sctp", tooLong]) {
      expect(errorOf(manifest({ discovery: { mdns: [type] } })).code).toBe("manifest-invalid");
    }
  });

  it("kennt permissions.location nur als read", () => {
    const ok = parseManifest(manifest({ permissions: { location: "read" } }));
    expect(ok.permissions).toEqual({ location: "read" });
    expect(errorOf(manifest({ permissions: { location: "write" } })).code).toBe("manifest-invalid");
  });

  it("nennt den Pfad im Settings-Schema", () => {
    const settings = {
      fields: [
        { type: "string", key: "a", label: "hello.a" },
        { type: "number", key: "b", label: "hello.b" },
        { type: "colour", key: "c", label: "hello.c" },
      ],
    };
    const err = errorOf(manifest({ settings }));
    expect(err.code).toBe("manifest-invalid");
    expect(err.details.field).toBe("settings.fields[2].type");
    expect(err.message).toContain("must be one of");
  });

  it("meldet Fehler im passenden Zweig einer Union", () => {
    const settings = { fields: [{ type: "number", key: "b", label: "hello.b", step: -1 }] };
    expect(errorOf(manifest({ settings })).details.field).toBe("settings.fields[0].step");
  });

  it("verlangt Pfade im Gerätetyp", () => {
    const devices = [
      {
        type: "plug",
        name: "hello.plug",
        provides: [],
        config: { fields: [{ type: "x", key: "k", label: "hello.k" }] },
      },
    ];
    expect(errorOf(manifest({ devices })).details.field).toBe("devices[0].config.fields[0].type");
  });

  it("prüft Capabilities der Gerätetypen und eigene Capabilities", () => {
    const own = {
      id: "hello.counter@1",
      name: "hello.counter",
      datapoints: [{ key: "count", type: "integer", label: "hello.count" }],
      commands: [{ name: "reset", label: "hello.reset", args: [], confirms: { count: "value" } }],
    };
    const device = (provides: string[]) => [{ type: "box", name: "hello.box", provides }];
    expect(parseManifest(manifest({ devices: device(["switch@1"]) })).devices).toHaveLength(1);
    expect(errorOf(manifest({ devices: device(["foo@1"]) })).details.field).toBe(
      "devices[0].provides[0]",
    );
    expect(
      errorOf(manifest({ capabilities: [own], devices: device(["hello.counter@1"]) })).details
        .field,
    ).toBe("capabilities[0].commands[0].confirms.count");
    const foreign = { ...own, id: "other.counter@1", commands: [] };
    expect(errorOf(manifest({ capabilities: [foreign] })).details.field).toBe("capabilities[0].id");
    const viaDependency = {
      dependencies: { modbus: "^1.0.0" },
      devices: device(["modbus.register@1"]),
    };
    expect(parseManifest(manifest(viaDependency)).devices).toHaveLength(1);
  });

  it("prüft ersetzte Gerätetypen (replaces)", () => {
    const config = {
      fields: [
        {
          type: "select",
          key: "mode",
          label: "hello.mode",
          options: [
            { value: "a", label: "hello.a" },
            { value: "b", label: "hello.b" },
          ],
        },
        { type: "secret", key: "token", label: "hello.token" },
      ],
    };
    const plug = (replaces: object[]) => ({
      ...{ type: "plug", name: "hello.plug", provides: ["switch@1", "meter.power@1"], config },
      replaces,
    });
    const meter = { type: "meter", provides: ["meter.power@1"], config: { mode: "b" } };
    expect(parseManifest(manifest({ devices: [plug([meter])] })).devices?.[0]?.replaces).toEqual([
      meter,
    ]);
    const fieldOf = (devices: object[]) => errorOf(manifest({ devices })).details.field;
    const other = { type: "meter", name: "hello.meter", provides: ["meter.power@1"] };
    expect(fieldOf([plug([meter]), other])).toBe("devices[0].replaces[0].type");
    expect(fieldOf([plug([meter, meter])])).toBe("devices[0].replaces[1].type");
    const second = {
      type: "socket",
      name: "hello.socket",
      provides: ["switch@1"],
      replaces: [meter],
    };
    expect(fieldOf([plug([meter]), second])).toBe("devices[1].replaces[0].type");
    expect(fieldOf([plug([{ ...meter, provides: ["battery@1"] }])])).toBe(
      "devices[0].replaces[0].provides",
    );
    expect(fieldOf([plug([{ ...meter, provides: [] }])])).toBe("devices[0].replaces[0].provides");
    expect(fieldOf([plug([{ ...meter, config: { nope: 1 } }])])).toBe(
      "devices[0].replaces[0].config.nope",
    );
    expect(fieldOf([plug([{ ...meter, config: { mode: "c" } }])])).toBe(
      "devices[0].replaces[0].config.mode",
    );
    expect(fieldOf([plug([{ ...meter, config: { token: "x" } }])])).toBe(
      "devices[0].replaces[0].config.token",
    );
    const many = Array.from({ length: 11 }, (_, i) => ({ ...meter, type: `old-${i}` }));
    expect(fieldOf([plug(many)])).toBe("devices[0].replaces");
    expect(replacedTypes(parseManifest(manifest({ devices: [plug([meter])] })))).toEqual(
      new Map([["meter", { type: "plug", provides: ["meter.power@1"], config: { mode: "b" } }]]),
    );
  });

  it("prüft vorgeschlagene Geräte (assets)", () => {
    const ess = (assets: unknown[], provides = ["meter.power@1", "battery@1"]) => ({
      ...{ type: "ess", name: "hello.ess", provides },
      assets,
    });
    const ok = parseManifest(manifest({ devices: [ess(["storage", "producer"])] }));
    expect(ok.devices?.[0]?.assets).toEqual(["storage", "producer"]);
    const errorFor = (device: object) => errorOf(manifest({ devices: [device] })).details;
    expect(errorFor(ess(["storage"], ["meter.power@1"]))).toMatchObject({
      field: "devices[0].assets[0]",
    });
    expect(errorOf(manifest({ devices: [ess(["storage"], ["meter.power@1"])] })).message).toContain(
      "does not fit provides of ess",
    );
    const shared = errorOf(manifest({ devices: [ess(["producer", "measurement"])] }));
    expect(shared.details.field).toBe("devices[0].assets[1]");
    expect(shared.message).toContain("shares a capability with an earlier entry");
    expect(errorFor(ess(["service"])).field).toBe("devices[0].assets[0]");
    expect(errorFor(ess(["storage", "storage"])).field).toBe("devices[0].assets");
    expect(errorFor(ess([])).field).toBe("devices[0].assets");
  });

  it("prüft Views: Namensraum, Label von Seiten, Pfade und requires", () => {
    const view = (extra: object) => ({
      slot: "page",
      module: "v.js",
      element: "hello-page",
      label: "hello.p",
      ...extra,
    });
    const fieldOf = (views: object[]) => errorOf(manifest({ views })).details.field;
    expect(fieldOf([view({ element: "other-page" })])).toBe("views[0].element");
    expect(fieldOf([view({ label: undefined })])).toBe("views[0].label");
    expect(fieldOf([view({}), view({ element: "hello-two" })])).toBe("views[1].path");
    expect(fieldOf([view({ slot: "dashboard.card", requires: ["foo@1"] })])).toBe(
      "views[0].requires[0]",
    );
    const card = view({ slot: "dashboard.card", requires: ["tariff.prices@1"], order: 5 });
    expect(
      parseManifest(manifest({ views: [view({}), { ...card, element: "hello-card" }] })).views,
    ).toHaveLength(2);
  });

  it("kennt die Symbole des Entwurfs und die alten Namen", () => {
    const page = (icon: string) => ({
      slot: "page",
      module: "v.js",
      element: "hello-page",
      label: "hello.p",
      icon,
    });
    for (const icon of ["plug", "tree", "sliders", "star"])
      expect(parseManifest(manifest({ views: [page(icon)] })).views?.[0]?.icon).toBe(icon);
    expect(errorOf(manifest({ views: [page("unbekannt")] })).details.field).toBe("views[0].icon");
  });

  it.each([
    [{ id: "Hello" }, "id"],
    [{ version: "1.0" }, "version"],
    [{ engines: {} }, "engines"],
    [{ name: "other.name" }, "name"],
    [{ engines: { voltgate: "^^1" } }, "engines.voltgate"],
    [{ worker: "../escape.mjs" }, "worker"],
    [{ dependencies: { hello: "^1.0.0" } }, "dependencies.hello"],
    [{ runtime: "process" }, "process"],
    [{ categories: ["locale"] }, "locales"],
    [{ unknownField: 1 }, ""],
  ])("lehnt %j ab (Feld %s)", (extra, field) => {
    expect(errorOf(manifest(extra)).details.field).toBe(field);
  });

  it("prüft Verweise im Settings-Schema", () => {
    const settings = {
      groups: [{ id: "main", label: "hello.main" }],
      fields: [
        { type: "boolean", key: "on", label: "hello.on", group: "main" },
        {
          type: "select",
          key: "mode",
          label: "hello.mode",
          options: [{ value: "a", label: "hello.a" }],
          default: "b",
        },
      ],
    };
    expect(errorOf(manifest({ settings })).details.field).toBe("settings.fields[1].default");
    const later = {
      fields: [{ type: "string", key: "x", label: "hello.x", visibleIf: { field: "y" } }],
    };
    expect(errorOf(manifest({ settings: later })).details.field).toBe(
      "settings.fields[0].visibleIf.field",
    );
  });
});

describe("parseManifest: Strategien", () => {
  const strategy = (extra: Record<string, unknown> = {}) => ({
    ...{ id: "s", name: "hello.s", uses: ["tariff.prices@1"], targets: ["consumer"] },
    ...extra,
  });
  const field = { type: "number", key: "limit", label: "hello.limit" };

  it("akzeptiert eine Strategie mit Config pro Zieltyp", () => {
    const config = { consumer: { fields: [field] } };
    expect(parseManifest(manifest({ strategies: [strategy({ config })] })).strategies).toHaveLength(
      1,
    );
  });

  it("meldet doppelte IDs, unbekannte Capabilities und Config ohne passendes Ziel", () => {
    const field = (strategies: unknown[]) => errorOf(manifest({ strategies })).details.field;
    expect(field([strategy(), strategy()])).toBe("strategies[1].id");
    expect(field([strategy({ uses: ["nope@1"] })])).toBe("strategies[0].uses[0]");
    const storageConfig = {
      storage: { fields: [{ ...{ type: "boolean", key: "x" }, label: "hello.x" }] },
    };
    expect(field([strategy({ config: storageConfig })])).toBe("strategies[0].config.storage");
  });

  it("verbietet Secrets in der Config einer Strategie", () => {
    const secret = { type: "secret", key: "token", label: "hello.token" };
    const config = { consumer: { fields: [secret] } };
    const err = errorOf(manifest({ strategies: [strategy({ config })] }));
    expect(err.details.field).toBe("strategies[0].config.consumer.fields[0].type");
  });
});

describe("isSafeRelativePath", () => {
  it.each(["a.mjs", "views/x.js", "i18n/de.json"])("erlaubt %s", (path) => {
    expect(isSafeRelativePath(path)).toBe(true);
  });
  it.each(["", "/abs", "../x", "a/../../x", "a\\b", "C:/x", "__proto__/x"])(
    "verbietet %s",
    (path) => {
      expect(isSafeRelativePath(path)).toBe(false);
    },
  );
});

describe("missingPackageFiles", () => {
  const base = ["voltgate-addon.json", "worker.mjs", "i18n/de.json", "i18n/en.json"];

  it("ist leer bei vollständigem Paket", () => {
    expect(missingPackageFiles(parseManifest(manifest()), base)).toEqual([]);
  });

  it("meldet fehlenden Worker, View und eigene Texte", () => {
    const views = [
      { slot: "page", module: "views/page.js", element: "hello-page", label: "hello.page" },
    ];
    const missing = missingPackageFiles(parseManifest(manifest({ views })), ["i18n/de.json"]);
    expect(missing.map((m) => m.path)).toEqual(["worker.mjs", "views/page.js", "i18n/en.json"]);
  });

  it("prüft Sprachpakete unter i18n/<lang>/<namespace>.json", () => {
    const pack = parseManifest(
      manifest({
        id: "lang-fr",
        name: "lang-fr.name",
        description: "lang-fr.description",
        categories: ["locale"],
        locales: ["fr"],
        worker: undefined,
      }),
    );
    expect(missingPackageFiles(pack, ["i18n/fr/core.json"])).toEqual([]);
    expect(missingPackageFiles(pack, ["i18n/fr.json"]).map((m) => m.field)).toEqual(["locales"]);
  });
});
