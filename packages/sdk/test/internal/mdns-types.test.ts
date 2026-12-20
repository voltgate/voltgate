import { describe, expect, it } from "vitest";
import { normalizeMdnsType, splitMdnsTypes } from "../../src/internal/index.js";

describe("mDNS-Typen", () => {
  it("vergleicht ohne Groß- und Kleinschreibung", () => {
    expect(normalizeMdnsType("_go-e_go-eCharger._tcp")).toBe("_go-e_go-echarger._tcp");
    expect(normalizeMdnsType("_shelly._tcp")).toBe("_shelly._tcp");
  });

  it("teilt nach dem alten Muster (Cores bis 0.10) auf", () => {
    const types = ["_shelly._tcp", "_go-e_go-eCharger._tcp", "_Hap._udp", "_hap._udp"];
    expect(splitMdnsTypes(types)).toEqual({
      mdns: ["_shelly._tcp", "_hap._udp"],
      extraMdns: ["_go-e_go-eCharger._tcp", "_Hap._udp"],
    });
    expect(splitMdnsTypes([])).toEqual({ mdns: [], extraMdns: [] });
  });
});
