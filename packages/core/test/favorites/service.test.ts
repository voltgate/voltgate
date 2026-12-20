// FavoriteService: Favoriten der Sitzung bzw. des ältesten Admins, Setzen nur mit Sitzung, keine Dienste
import { describe, expect, it } from "vitest";
import { FavoriteService } from "../../src/auth/favorite-service.js";

function setup(admin: { id: number } | null = { id: 1 }) {
  const stored = new Map<number, string[]>();
  const published: unknown[] = [];
  const registered: string[] = [];
  const functions: Record<string, string> = { plug: "consumer", tarif: "service" };
  const service = new FavoriteService({
    favorites: {
      list: (user) => stored.get(user) ?? [],
      add: (user, asset) => void stored.set(user, [...(stored.get(user) ?? []), asset]),
      remove: (user, asset) => {
        stored.set(
          user,
          (stored.get(user) ?? []).filter((id) => id !== asset),
        );
        return true;
      },
    },
    users: { oldestAdmin: () => (admin ?? undefined) as never },
    assets: { find: (id) => (functions[id] ? ({ function: functions[id] } as never) : undefined) },
    events: {
      register: (name) => void registered.push(name),
      publish: (name, payload) => void published.push({ name, payload }),
    },
  });
  return { service, stored, published, registered };
}

describe("FavoriteService", () => {
  it("registriert das WS-Thema favorites", () => {
    expect(setup().registered).toEqual(["favorites"]);
  });

  it("liefert ohne Sitzung die Favoriten des ältesten Admins, vor dem Setup keine", () => {
    const { service, stored } = setup();
    stored.set(1, ["plug"]);
    expect(service.list(null)).toEqual({ assets: ["plug"], owner: "admin" });
    expect(setup(null).service.list(null)).toEqual({ assets: [], owner: null });
  });

  it("setzt und entfernt Favoriten der Sitzung und meldet den Benutzer", () => {
    const { service, published } = setup();
    expect(service.add({ id: 7 }, "plug")).toEqual({ assets: ["plug"], owner: "session" });
    expect(service.remove({ id: 7 }, "plug")).toEqual({ assets: [], owner: "session" });
    expect(published).toEqual([
      { name: "favorites", payload: { user: 7 } },
      { name: "favorites", payload: { user: 7 } },
    ]);
  });

  it("verlangt zum Setzen eine Sitzung (403)", () => {
    const { service, published } = setup();
    expect(() => service.add(null, "plug")).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => service.remove(null, "plug")).toThrow(expect.objectContaining({ status: 403 }));
    expect(published).toEqual([]);
  });

  it("lehnt unbekannte Geräte (404) und Dienste (422) ab, ohne zu speichern", () => {
    const { service, stored } = setup();
    expect(() => service.add({ id: 7 }, "nix")).toThrow(
      expect.objectContaining({ status: 404, code: "asset-not-found" }),
    );
    expect(() => service.add({ id: 7 }, "tarif")).toThrow(
      expect.objectContaining({ status: 422, code: "function-invalid" }),
    );
    expect(stored.size).toBe(0);
  });
});
