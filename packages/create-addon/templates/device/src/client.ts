// HTTP-Client des Geräts (Beispiel-API): GET /status liest Zustand, Leistung und Zähler, POST /switch
// schaltet. Passe Pfade und Felder an dein Gerät an.
const TIMEOUT_MS = 5000;

export interface PlugAddress {
  host: string;
  port: number;
}

export interface PlugStatus {
  on: boolean;
  /** Leistung in W */
  power: number;
  /** Zählerstand in Wh */
  energy: number;
}

export class PlugClient {
  constructor(private readonly address: PlugAddress) {}

  async status(): Promise<PlugStatus> {
    const body = await this.call("GET", "/status");
    if (typeof body.on !== "boolean" || typeof body.power !== "number") {
      throw new Error(`Unexpected answer from /status: ${JSON.stringify(body)}`);
    }
    return { on: body.on, power: body.power, energy: Number(body.energy ?? 0) };
  }

  async switch(on: boolean): Promise<void> {
    await this.call("POST", "/switch", { on });
  }

  private async call(method: string, path: string, body?: unknown) {
    const { host, port } = this.address;
    const response = await fetch(`http://${host}:${port}${path}`, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }
}
