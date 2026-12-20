// mDNS-Quellen der Discovery: `bonjour-service` im Betrieb, eine JSON-Datei in E2E-Tests
import type { Clock } from "@voltgate/sdk";
import {
  errorMessage,
  formatIssues,
  normalizeMdnsType,
  realFloor,
  schemaIssues,
} from "@voltgate/sdk/internal";
import { MdnsService } from "@voltgate/sdk/schema";
import Bonjour from "bonjour-service";
import { readFile } from "node:fs/promises";
import Type from "typebox";
import type { CoreLogger } from "../logger.js";

/** Austauschbare mDNS-Quelle (in Tests ein Fake, der Treffer einspielt) */
export interface MdnsBrowser {
  /** Sucht nach den Service-Typen (`_shelly._tcp`) und liefert die Treffer nach `windowMs` */
  search(types: string[], windowMs: number): Promise<MdnsService[]>;
  close(): void;
}

/** Wartezeit auf Antworten; im Zeitraffer mindestens dieselbe echte Zeit */
const MIN_REAL_WINDOW_MS = 3_000;

type BonjourService = InstanceType<typeof Bonjour.Service>;

/** Öffnet den Multicast-Socket erst bei der ersten Suche */
export class BonjourBrowser implements MdnsBrowser {
  private bonjour: Bonjour | null = null;

  constructor(
    private readonly clock: Clock,
    private readonly logger: CoreLogger,
  ) {}

  async search(types: string[], windowMs: number): Promise<MdnsService[]> {
    const found = new Map<string, MdnsService>();
    const browsers = types.map((each) => {
      const { type, protocol } = splitType(each);
      const onUp = (service: BonjourService) =>
        found.set(`${each}|${service.name}`, toMdnsService(each, service));
      return this.instance().find({ type, protocol }, onUp);
    });
    await this.wait(realFloor(this.clock, windowMs, MIN_REAL_WINDOW_MS));
    browsers.forEach((browser) => browser.stop());
    return [...found.values()];
  }

  close(): void {
    this.bonjour?.destroy();
    this.bonjour = null;
  }

  private instance(): Bonjour {
    this.bonjour ??= new Bonjour(undefined, (err: unknown) =>
      this.logger.warn("mdns failed", { error: errorMessage(err) }),
    );
    return this.bonjour;
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.clock.setTimeout(resolve, ms));
  }
}

/** `_shelly._tcp` → `{type: "shelly", protocol: "tcp"}` */
export function splitType(serviceType: string): { type: string; protocol: "tcp" | "udp" } {
  const [type = "", protocol = ""] = serviceType.split(".");
  return { type: type.replace(/^_/, ""), protocol: protocol === "_udp" ? "udp" : "tcp" };
}

function toMdnsService(type: string, service: BonjourService): MdnsService {
  // IPv4 zuerst: Geräte im Heimnetz sind darüber sicher erreichbar
  const addresses = [...(service.addresses ?? [])].sort((a, b) => ipv6(a) - ipv6(b));
  return {
    name: service.name,
    type,
    host: service.host,
    addresses,
    port: service.port,
    txt: txtOf(service.txt),
  };
}

function ipv6(address: string): number {
  return address.includes(":") ? 1 : 0;
}

/** TXT-Werte kommen als String, Buffer oder `true` (Schlüssel ohne Wert) */
function txtOf(txt: unknown): Record<string, string> {
  if (typeof txt !== "object" || txt === null) return {};
  const entries = Object.entries(txt as Record<string, unknown>);
  return Object.fromEntries(
    entries.map(([key, value]) => [key, Buffer.isBuffer(value) ? value.toString() : String(value)]),
  );
}

const MdnsFile = Type.Object({ services: Type.Array(MdnsService) });

/** Liest die Treffer bei jeder Suche aus einer Datei `{services: [...]}` (E2E-Tests) */
export class FileMdnsBrowser implements MdnsBrowser {
  constructor(private readonly path: string) {}

  async search(types: string[]): Promise<MdnsService[]> {
    const parsed: unknown = JSON.parse(await readFile(this.path, "utf8"));
    const issues = schemaIssues(MdnsFile, parsed);
    if (issues.length > 0) throw new Error(`${this.path}: ${formatIssues(issues)}`);
    return matchingServices((parsed as { services: MdnsService[] }).services, types);
  }

  close(): void {}
}

/**
 * Treffer zu den gesuchten Typen, ohne Groß- und Kleinschreibung; `type` des Treffers ist der
 * gesuchte Typ (wie bei `BonjourBrowser`)
 */
export function matchingServices(services: MdnsService[], types: string[]): MdnsService[] {
  const wanted = new Map(types.map((type) => [normalizeMdnsType(type), type]));
  return services.flatMap((service) => {
    const type = wanted.get(normalizeMdnsType(service.type));
    return type === undefined ? [] : [{ ...service, type }];
  });
}
