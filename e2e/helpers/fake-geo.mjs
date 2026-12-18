// Lokaler Ersatz für Nominatim und die OSM-Kacheln in E2E-Tests: `GET /search` mit festen Treffern
// für „Lindenweg“, leerer Liste sonst und 500 für „fehler“; `GET /tiles/{z}/{x}/{y}.png` liefert ein
// 1×1-PNG. Jede Anfrage steht samt Suchtext und User-Agent in `requests`.
import { createServer } from "node:http";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** Treffer im Format von Nominatim (`format=jsonv2`, `addressdetails=1`) */
export const LINDENWEG_HITS = [
  {
    lat: "47.9873100",
    lon: "7.8829400",
    display_name: "12, Lindenweg, Freiburg im Breisgau, 79117, Deutschland",
    address: { country_code: "de" },
  },
  {
    lat: "47.9171000",
    lon: "7.7006000",
    display_name: "12, Lindenweg, Bad Krozingen, 79189, Deutschland",
    address: { country_code: "de" },
  },
];

function searchResponse(q) {
  if (/fehler/i.test(q)) return { status: 500, body: "{}" };
  return { status: 200, body: JSON.stringify(/lindenweg/i.test(q) ? LINDENWEG_HITS : []) };
}

export class FakeGeoServer {
  /** @type {{path: string, q: string | null, userAgent: string | undefined}[]} */
  requests = [];
  url = "";

  constructor() {
    this.server = createServer((req, res) => this.handle(req, res));
  }

  handle(req, res) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const q = url.searchParams.get("q");
    this.requests.push({ path: url.pathname, q, userAgent: req.headers["user-agent"] });
    if (url.pathname === "/search") {
      const { status, body } = searchResponse(q ?? "");
      res.writeHead(status, { "content-type": "application/json" }).end(body);
    } else if (/^\/tiles\/\d+\/\d+\/\d+\.png$/.test(url.pathname)) {
      res.writeHead(200, { "content-type": "image/png" }).end(PNG);
    } else {
      res.writeHead(404).end();
    }
  }

  /** `geocodeUrl` und `tileUrl` für die config.json */
  get config() {
    return { geocodeUrl: this.url, tileUrl: `${this.url}/tiles/{z}/{x}/{y}.png` };
  }

  async start(port = 0) {
    await new Promise((done) => this.server.listen(port, "127.0.0.1", done));
    this.url = `http://127.0.0.1:${this.server.address().port}`;
    return this;
  }

  close() {
    this.server.closeAllConnections();
    return new Promise((done) => this.server.close(() => done(undefined)));
  }
}
