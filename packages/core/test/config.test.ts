import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/cli/args.js";
import { loadConfig } from "../src/config.js";

function configFile(content: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), "voltgate-config-")), "config.json");
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

describe("loadConfig", () => {
  it("ergänzt Standardwerte, wenn die Standarddatei fehlt", async () => {
    const config = await loadConfig(parseArgs([], { VOLTGATE_CONFIG: undefined }));
    expect(config).toMatchObject({
      host: "0.0.0.0",
      port: 80,
      dataDir: "/var/lib/voltgate",
      logLevel: "info",
    });
  });

  it("liest die Datei und löst relative Pfade auf", async () => {
    const path = configFile({
      port: 8080,
      dataDir: "data",
      timeScale: 60,
      releaseUrl: "http://pi:9000/",
    });
    const config = await loadConfig(parseArgs(["--config", path]));
    expect(config.port).toBe(8080);
    expect(config.dataDir).toBe(join(path, "..", "data"));
    expect(config).toMatchObject({ timeScale: 60, releaseUrl: "http://pi:9000/" });
  });

  it("lässt CLI-Argumente die Datei überschreiben", async () => {
    const path = configFile({ port: 8080 });
    const config = await loadConfig(
      parseArgs(["--config", path, "--port", "7090", "--data-dir", "/tmp/v"]),
    );
    expect(config).toMatchObject({ port: 7090, dataDir: "/tmp/v" });
  });

  it("nimmt den Ordner der mitgelieferten Addons; das letzte Argument gilt", async () => {
    const path = configFile({ bundledAddonsDir: "/opt/a" });
    const args = [
      "--config",
      path,
      "--bundled-addons-dir",
      "/tmp/b",
      "--bundled-addons-dir",
      "/tmp/c",
    ];
    expect((await loadConfig(parseArgs(args))).bundledAddonsDir).toBe("/tmp/c");
  });

  it("nimmt eine Startzeit der Uhr und prüft ihr Format", async () => {
    const path = configFile({});
    const start = ["--config", path, "--start-time", "2026-06-21T10:00:00+02:00"];
    expect(await loadConfig(parseArgs(start))).toMatchObject({
      startTime: "2026-06-21T10:00:00+02:00",
    });
    const wrong = ["--config", path, "--start-time", "morgen"];
    await expect(loadConfig(parseArgs(wrong))).rejects.toThrow(/startTime/);
  });

  it("allowedHosts: Namen in Kleinbuchstaben; Schema, Port oder Pfad sind ein Fehler", async () => {
    const load = (allowedHosts?: string[]) =>
      loadConfig(parseArgs(["--config", configFile({ allowedHosts })]));
    expect((await load()).allowedHosts).toEqual([]);
    expect((await load(["Voltgate.Example.org"])).allowedHosts).toEqual(["voltgate.example.org"]);
    for (const wrong of ["https://a.example", "a.example:8080", "a.example/x", "*.example", ""])
      await expect(load([wrong]), wrong).rejects.toThrow(/allowedHosts/);
  });

  it("Adresssuche und Karte: Standard OSM, leer heißt aus, Kacheln mit Platzhaltern", async () => {
    const defaults = await loadConfig(parseArgs(["--config", configFile({})]));
    expect(defaults).toMatchObject({
      geocodeUrl: "https://nominatim.openstreetmap.org",
      tileUrl: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
    });
    const off = await loadConfig(
      parseArgs(["--config", configFile({ geocodeUrl: "", tileUrl: "" })]),
    );
    expect(off).toMatchObject({ geocodeUrl: "", tileUrl: "" });
    const own = configFile({ tileUrl: "https://tiles.example/{z}/{x}/{y}.png" });
    expect((await loadConfig(parseArgs(["--config", own]))).tileUrl).toContain("tiles.example");
    const noPlaceholder = configFile({ tileUrl: "https://tiles.example/{z}/{x}.png" });
    await expect(loadConfig(parseArgs(["--config", noPlaceholder]))).rejects.toThrow(
      /tileUrl braucht \{z\}, \{x\} und \{y\}/,
    );
    const ftp = configFile({ geocodeUrl: "ftp://geo.example" });
    await expect(loadConfig(parseArgs(["--config", ftp]))).rejects.toThrow(/geocodeUrl/);
  });

  it("meldet ungültige Werte mit Pfad", async () => {
    const path = configFile({ port: 0, extra: true });
    await expect(loadConfig(parseArgs(["--config", path]))).rejects.toThrow(
      /port: must be >= 1.*unknown properties extra|unknown properties extra.*port/,
    );
  });

  it("meldet kaputtes JSON und eine fehlende ausdrückliche Datei", async () => {
    await expect(loadConfig(parseArgs(["--config", configFile("{")]))).rejects.toThrow(/kein JSON/);
    await expect(loadConfig(parseArgs(["--config", "/nonexistent/c.json"]))).rejects.toThrow(
      /nicht lesbar/,
    );
  });
});

describe("parseArgs", () => {
  it("erkennt reset-password und unbekannte Argumente", () => {
    expect(parseArgs(["reset-password"]).command).toBe("reset-password");
    expect(parseArgs(["reset-password"]).login).toBeUndefined();
    expect(parseArgs(["reset-password", "jonas", "--port", "1"])).toMatchObject({
      command: "reset-password",
      login: "jonas",
      overrides: { port: 1 },
    });
    expect(() => parseArgs(["--nope", "1"])).toThrow(/Unbekanntes Argument/);
    expect(() => parseArgs(["--port"])).toThrow(/erwartet einen Wert/);
    expect(() => parseArgs(["--port", "x"])).toThrow(/erwartet eine Zahl/);
  });
});
