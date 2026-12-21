// Anordnung der Übersicht je Benutzer (`/api/v1/dashboard`): lädt sie beim ersten Rendern und bei
// jedem Wechsel der Sitzung (dann auch `onUserChange`, z. B. Favoriten neu laden); ohne Anmeldung
// gilt die Standard-Anordnung und Anordnen ist aus.
// Speichern ändert sofort die Anzeige und schickt nur das geänderte Feld.
import type { DashboardLayout, DashboardLayoutPatch } from "@voltgate/sdk/schema";
import type { ViewContext } from "@voltgate/sdk/view";
import type { ReactiveController, ReactiveControllerHost } from "lit";

const DASHBOARD = "/api/v1/dashboard";

/** Leere Listen = Standard-Anordnung */
export const DEFAULT_LAYOUT: DashboardLayout = {
  ...{ kpis: [], main: [], cards: [], devices: [] },
  cardOptions: {},
};

type LayoutHost = ReactiveControllerHost & { ctx: ViewContext };

export class LayoutController implements ReactiveController {
  layout: DashboardLayout = DEFAULT_LAYOUT;
  /** Karten und Zeilen lassen sich ziehen */
  arranging = false;
  /** Benutzer, dessen Anordnung gilt (`null` ohne Anmeldung); `undefined` vor dem ersten Rendern */
  private user: number | null | undefined = undefined;

  constructor(
    private readonly host: LayoutHost,
    private readonly onError: (err: unknown) => void,
    private readonly onUserChange: () => void = () => undefined,
  ) {
    host.addController(this);
  }

  hostUpdate(): void {
    const user = this.host.ctx.session().user?.id ?? null;
    if (user === this.user) return;
    if (this.user !== undefined) this.onUserChange();
    Object.assign(this, { user, layout: DEFAULT_LAYOUT, arranging: false });
    if (user !== null) void this.load();
  }

  /** Nur mit Anmeldung */
  canArrange(): boolean {
    return this.user !== null && this.user !== undefined;
  }

  toggle(): void {
    this.arranging = !this.arranging;
    this.host.requestUpdate();
  }

  async save(patch: DashboardLayoutPatch): Promise<void> {
    this.layout = { ...this.layout, ...patch };
    this.host.requestUpdate();
    try {
      await this.host.ctx.api(DASHBOARD, { method: "PUT", body: patch });
    } catch (err) {
      this.onError(err);
    }
  }

  private async load(): Promise<void> {
    const user = this.user;
    try {
      const layout = await this.host.ctx.api<DashboardLayout>(DASHBOARD);
      // Inzwischen eine andere Sitzung: deren Anordnung lädt gerade
      if (user !== this.user) return;
      // Fehlende Felder (ältere Antworten) gelten als Standard
      this.layout = { ...DEFAULT_LAYOUT, ...layout };
      this.host.requestUpdate();
    } catch (err) {
      this.onError(err);
    }
  }
}
