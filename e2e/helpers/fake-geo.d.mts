// Typen für fake-geo.mjs
export const LINDENWEG_HITS: {
  lat: string;
  lon: string;
  display_name: string;
  address: { country_code: string };
}[];

export interface GeoRequest {
  path: string;
  q: string | null;
  userAgent: string | undefined;
}

export class FakeGeoServer {
  requests: GeoRequest[];
  url: string;
  readonly config: { geocodeUrl: string; tileUrl: string };
  start(port?: number): Promise<this>;
  close(): Promise<void>;
}
