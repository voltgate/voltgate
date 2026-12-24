// Vorschau des Gerätedetails: gespeicherter Stand (`saved`) und Stand mit Entwurf (`current`) aus
// dem Core. Mit `canSetTarget` über `POST …/outlook/preview` (frisch, auch ohne Erlaubnis), sonst
// `GET …/outlook`. Entwürfe entprellt 400 ms; nur die Antwort der letzten Anfrage zählt. Neu geladen,
// sobald der Regelzyklus um 60 s weiter ist.
import type { AssetOutlook, ControlSummary, OutlookPreviewBody } from "@voltgate/sdk/schema";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { api } from "../../api.js";
import { errorText } from "../../errors.js";
import { subscribe } from "../../ws.js";

const DEBOUNCE_MS = 400;
const RELOAD_MS = 60_000;
const EMPTY: OutlookPreviewBody = { targets: {} };

export class PreviewController implements ReactiveController {
  /** Ausblick ohne Entwurf */
  saved: AssetOutlook | null = null;
  /** Ausblick mit Entwurf (ohne Entwurf gleich `saved`) */
  current: AssetOutlook | null = null;
  /** Fehlertext der letzten Anfrage; der letzte Stand bleibt */
  error = "";
  loading = false;
  private asset = "";
  private editable = false;
  private body: OutlookPreviewBody = EMPTY;
  private sequence = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private loadedAt = 0;
  private stop: (() => void) | undefined;

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  hostConnected(): void {
    this.stop = subscribe("control", (payload) => this.onControl(payload as ControlSummary | null));
  }

  hostDisconnected(): void {
    this.stop?.();
    clearTimeout(this.timer);
  }

  /**
   * Gerät der Seite und ob die Sitzung Ziele setzen darf (`canSetTarget`); ein anderes Gerät bzw.
   * Recht lädt sofort neu und vergisst den Entwurf
   */
  attach(asset: string, editable: boolean): void {
    if (asset === this.asset && editable === this.editable) return;
    clearTimeout(this.timer);
    Object.assign(this, { asset, editable, body: EMPTY, saved: null, current: null, error: "" });
    void this.run(true);
  }

  /** Entwurf geändert: neu rechnen nach 400 ms Ruhe; `savedChanged` nach dem Speichern */
  request(body: OutlookPreviewBody, savedChanged = false): void {
    this.body = body;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(savedChanged), DEBOUNCE_MS);
  }

  /** Neuer Regelzyklus: gespeicherten Stand (und Entwurf) frisch rechnen, höchstens jede Minute */
  private onControl(summary: ControlSummary | null): void {
    if (!summary || !this.asset) return;
    // Der erste Stand kam schon mit `attach`
    if (this.loadedAt === 0) this.loadedAt = summary.ts;
    if (summary.ts - this.loadedAt < RELOAD_MS) return;
    this.loadedAt = summary.ts;
    void this.run(true);
  }

  /** Es gibt einen Entwurf (Vorschau mit Zielen, die vom gespeicherten Stand abweichen) */
  get drafted(): boolean {
    return Object.keys(this.body.targets).length > 0;
  }

  private async run(withSaved: boolean): Promise<void> {
    const sequence = ++this.sequence;
    this.loading = true;
    this.host.requestUpdate();
    try {
      const [saved, current] = await this.fetchBoth(withSaved);
      if (sequence !== this.sequence) return;
      if (saved) this.saved = saved;
      Object.assign(this, { current, error: "" });
    } catch (err) {
      if (sequence === this.sequence) this.error = errorText(err);
    } finally {
      if (sequence === this.sequence) this.loading = false;
      this.host.requestUpdate();
    }
  }

  /** Gespeicherter Stand (wenn nötig) und Stand mit Entwurf; ohne Entwurf genügt eine Anfrage */
  private async fetchBoth(withSaved: boolean): Promise<[AssetOutlook | null, AssetOutlook]> {
    const drafted = Object.keys(this.body.targets).length > 0;
    if (!drafted) {
      const saved = await this.fetch(EMPTY);
      return [saved, saved];
    }
    return Promise.all([withSaved ? this.fetch(EMPTY) : null, this.fetch(this.body)]);
  }

  private fetch(body: OutlookPreviewBody): Promise<AssetOutlook> {
    const path = `/api/v1/assets/${encodeURIComponent(this.asset)}/outlook`;
    if (!this.editable) return api<AssetOutlook>(path);
    return api<AssetOutlook>(`${path}/preview`, { method: "POST", body });
  }
}
