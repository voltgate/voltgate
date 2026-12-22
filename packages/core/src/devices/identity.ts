// Feste Kennung je Verbindung (→ ADR-009): Die erste Meldung des Geräts wird vorläufig übernommen,
// ein Verbindungstest bestätigt sie. Meldet das Gerät später eine andere Kennung, antwortet unter
// der Adresse ein anderes Gerät: Datenpunkte gelten als `error`, Befehle enden mit 409, bis die
// Kennung wieder passt oder ein neuer Test sie bestätigt. Abweichungen stehen nur im Speicher; nach
// einem Neustart meldet der Worker die Kennung erneut.
import type { DeviceIdentity } from "@voltgate/sdk/schema";
import type { CoreLogger } from "../logger.js";
import type { DatapointStore } from "./datapoints.js";
import type { DeviceRecord, DeviceStore } from "./device-store.js";
import { DeviceError } from "./errors.js";

export interface IdentityOptions {
  store: DeviceStore;
  datapoints: DatapointStore;
  logger: CoreLogger;
}

export class DeviceIdentities {
  /** Gerät → abweichende gemeldete Kennung */
  private readonly mismatches = new Map<string, string>();
  /** Zuletzt geloggte Abweichung je Gerät (jede nur einmal) */
  private readonly logged = new Map<string, string>();

  constructor(private readonly opts: IdentityOptions) {}

  /** Meldung des Workers (`device.identity`) */
  report(device: DeviceRecord, reported: string): void {
    const fields = { device: device.id, identity: reported };
    if (device.identity === null) {
      this.opts.store.setIdentity(device.id, reported, false);
      this.opts.logger.info("device identity adopted", fields);
    } else if (device.identity === reported) {
      if (this.clear(device.id)) this.opts.logger.info("device identity matches again", fields);
    } else this.mismatch(device, reported);
  }

  /** Abweichung aufheben (neue bestätigte Kennung, Kennung gelöscht, Gerät entfernt) */
  clear(id: string): boolean {
    this.logged.delete(id);
    if (!this.mismatches.delete(id)) return false;
    this.opts.datapoints.setBlocked(id, false);
    return true;
  }

  /** Kennung für `DeviceInfo`; `null` ohne gespeicherte */
  infoOf(device: DeviceRecord): DeviceIdentity | null {
    if (device.identity === null) return null;
    const mismatch = this.mismatches.get(device.id) ?? null;
    return { value: device.identity, confirmed: device.identityConfirmed, mismatch };
  }

  isMismatched(id: string): boolean {
    return this.mismatches.has(id);
  }

  /** Vor jedem Befehl: bei einer Abweichung 409 `device-identity-mismatch` */
  assertMatches(device: DeviceRecord): void {
    const reported = this.mismatches.get(device.id);
    if (reported === undefined) return;
    throw new DeviceError(
      "device-identity-mismatch",
      `Device ${device.id} reports another identity`,
      {
        device: device.id,
        ...{ expected: device.identity, reported },
      },
    );
  }

  private mismatch(device: DeviceRecord, reported: string): void {
    this.mismatches.set(device.id, reported);
    this.opts.datapoints.setBlocked(device.id, true);
    if (this.logged.get(device.id) === reported) return;
    this.logged.set(device.id, reported);
    this.opts.logger.warn("device identity mismatch", {
      ...{ device: device.id, expected: device.identity ?? "", reported },
    });
  }
}
